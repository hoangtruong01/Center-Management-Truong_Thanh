import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Model, Types } from 'mongoose';
import { hasSucceededSince, recordJobRun } from '../job-runs/job-runs';
import {
  NotificationsService,
  type OnceNotification,
} from '../notifications/notifications.service';
import { findStudentParentRecipients } from '../notifications/student-parent-recipients';
import { User, UserDocument } from '../users/schemas/user.schema';
import { formatVnd } from '../utils/format-vnd';
import { runWithJobLock } from '../utils/job-lock';
import {
  VN_TIME_ZONE,
  addDaysToDateKey,
  vnDateKey,
  vnDateTime,
} from '../utils/vn-time';
import { UNPAID_STATUSES } from './overdue-debt';
import type { ChargeChange } from './payment-requests.service';
import {
  ClassPaymentRequest,
  ClassPaymentRequestDocument,
  ClassPaymentRequestStatus,
} from './schemas/class-payment-request.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestDocument,
} from './schemas/student-payment-request.schema';

/** Số ngày đã qua hạn ở mỗi mốc nhắc (âm là chưa tới hạn). Không có mốc nào khác. */
const REMINDERS = [
  { overdueDays: -3, title: 'Học phí còn 3 ngày là đến hạn' },
  { overdueDays: 0, title: 'Hôm nay là hạn đóng học phí' },
  { overdueDays: 3, title: 'Học phí đã quá hạn 3 ngày' },
  { overdueDays: 7, title: 'Học phí đã quá hạn 7 ngày' },
];

type Charge = Pick<
  StudentPaymentRequest,
  | 'studentId'
  | 'studentName'
  | 'className'
  | 'title'
  | 'finalAmount'
  | 'dueDate'
  | 'classPaymentRequestId'
> & { _id: Types.ObjectId };

const CHARGE_FIELDS = {
  studentId: 1,
  studentName: 1,
  className: 1,
  title: 1,
  finalAmount: 1,
  dueDate: 1,
  classPaymentRequestId: 1,
};

/** Màn học phí của một em, mở sẵn một khoản. Web đổi phần đầu thành /payment, giữ tham số. */
export const tuitionLink = (studentId: string, requestId?: string) =>
  `/(tabs)/payments?child=${studentId}${requestId ? `&request=${requestId}` : ''}`;

const dateLabel = (date: Date) =>
  vnDateKey(date).split('-').reverse().join('/');

/** Phụ huynh có thể có nhiều con nên câu của phụ huynh kèm tên em. */
function describe(charge: Charge, toStudent: boolean): string {
  const due = charge.dueDate
    ? `, hạn nộp ${dateLabel(charge.dueDate)}`
    : '';
  const owner = toStudent ? '' : ` của ${charge.studentName}`;
  return `${charge.title} lớp ${charge.className}${owner}: ${formatVnd(charge.finalAmount)}${due}.`;
}

/** NTF-01: báo khoản học phí mới và nhắc theo hạn nộp. */
@Injectable()
export class TuitionNoticesService {
  private readonly logger = new Logger(TuitionNoticesService.name);

  constructor(
    @InjectModel(ClassPaymentRequest.name)
    private readonly classRequests: Model<ClassPaymentRequestDocument>,
    @InjectModel(StudentPaymentRequest.name)
    private readonly charges: Model<StudentPaymentRequestDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Khoản thu vừa tới gia đình (vừa tạo, hoặc vừa được duyệt vượt trần): báo từng học sinh còn
   * phải trả và phụ huynh, mỗi người một lần dù gọi lại. Lỗi chỉ ghi log vì khoản thu đã có.
   */
  async chargeOpened(request: ClassPaymentRequest): Promise<void> {
    const { _id, status } = request as ClassPaymentRequestDocument;
    if (status !== ClassPaymentRequestStatus.ACTIVE) return;
    try {
      const owing = await this.charges
        .find(
          { classPaymentRequestId: _id, status: { $in: UNPAID_STATUSES } },
          CHARGE_FIELDS,
        )
        .lean<Charge[]>();
      const byStudent = new Map(owing.map((c) => [String(c.studentId), c]));
      const recipients = await findStudentParentRecipients(this.users, [
        ...byStudent.keys(),
      ]);
      await this.notifications.createManyOnce(
        recipients.map(({ userId, studentId }) => {
          const charge = byStudent.get(studentId)!;
          return {
            dto: {
              userId,
              studentId,
              type: 'info',
              title: 'Có khoản học phí mới',
              body: describe(charge, userId === studentId),
              link: tuitionLink(studentId, String(charge._id)),
            },
            dedupeKey: `payment:opened:${String(_id)}:${studentId}`,
          };
        }),
      );
    } catch (error) {
      this.logger.warn(
        `Không gửi được thông báo khoản thu mới: ${(error as Error).message}`,
      );
    }
  }

  /**
   * FIN-04: admin vừa sửa khoản của một em. Báo số tiền hoặc hạn mới, không nêu lý do. Lỗi chỉ ghi
   * log vì khoản đã đổi.
   */
  async chargeChanged(
    { charge, action, from, to }: ChargeChange,
    paymentsClosed: boolean,
  ): Promise<void> {
    const due = charge.dueDate
      ? `, hạn nộp ${dateLabel(charge.dueDate)}`
      : '';
    const { title, detail } = {
      adjust: () => ({
        title: 'Học phí vừa được điều chỉnh',
        detail: `${formatVnd(from as number)} thành ${formatVnd(to as number)}${due}`,
      }),
      waive: () => ({
        title: 'Khoản học phí được miễn',
        detail: 'không phải đóng khoản này',
      }),
      unwaive: () => ({
        title: 'Khoản học phí không còn được miễn',
        detail: `phải đóng ${formatVnd(charge.finalAmount)}${due}`,
      }),
      extend: () => ({
        title: 'Hạn nộp học phí vừa thay đổi',
        detail: `hạn nộp mới là ${dateLabel(to as Date)}, số tiền ${formatVnd(charge.finalAmount)}`,
      }),
    }[action]();
    const closed = !paymentsClosed
      ? ''
      : action === 'waive'
        ? ' Giao dịch đang chờ đã được huỷ.'
        : ' Giao dịch đang chờ đã được huỷ, vui lòng thanh toán lại theo số mới.';
    try {
      const recipients = await findStudentParentRecipients(this.users, [
        String(charge.studentId),
      ]);
      const dedupeKey = `payment:changed:${String(charge._id)}:${String(new Types.ObjectId())}`;
      await this.notifications.createManyOnce(
        recipients.map(({ userId, studentId }) => ({
          dto: {
            userId,
            studentId,
            type: 'info',
            title,
            body: `${charge.title} lớp ${charge.className}${userId === studentId ? '' : ` của ${charge.studentName}`}: ${detail}.${closed}`,
            link: tuitionLink(studentId, String(charge._id)),
          },
          dedupeKey,
        })),
      );
    } catch (error) {
      this.logger.warn(
        `Không gửi được thông báo sửa khoản thu: ${(error as Error).message}`,
      );
    }
  }

  /** Gửi lúc 08:00 giờ VN. Các giờ sau chỉ để chạy bù khi lượt trước lỗi hoặc máy chủ tắt. */
  @Cron('0 0 8-19 * * *', { name: 'tuition-reminder', timeZone: VN_TIME_ZONE })
  async handleReminders(now: Date = new Date()): Promise<void> {
    if (process.env.DISABLE_CRON === 'true') return;
    const { db } = this.charges;
    await runWithJobLock(db, 'tuition-reminder', 10 * 60_000, async () => {
      const today = vnDateTime(vnDateKey(now));
      if (await hasSucceededSince(db, 'tuition-reminder', today)) return;
      await recordJobRun(db, 'tuition-reminder', () => this.remind(now));
    });
  }

  /**
   * Nhắc các khoản có hạn rơi đúng một mốc trong hôm nay, nên khoản quá hạn từ lâu không bị gửi
   * dồn. Mỗi em một thông báo mỗi ngày, gửi phụ huynh; em chưa có phụ huynh liên kết thì gửi em.
   */
  async remind(now: Date = new Date()): Promise<void> {
    const todayKey = vnDateKey(now);
    const today = vnDateTime(todayKey);
    const due = await this.charges
      .find(
        {
          status: { $in: UNPAID_STATUSES },
          // Khoản tạo hôm nay vừa có thông báo "khoản mới" kèm hạn nộp.
          createdAt: { $lt: today },
          $or: REMINDERS.map(({ overdueDays }) => ({
            dueDate: {
              $gte: vnDateTime(addDaysToDateKey(todayKey, -overdueDays)),
              $lt: vnDateTime(addDaysToDateKey(todayKey, 1 - overdueDays)),
            },
          })),
        },
        CHARGE_FIELDS,
      )
      .sort({ dueDate: 1, _id: 1 })
      .lean<Charge[]>();
    if (due.length === 0) return;

    const open = await this.classRequests.distinct('_id', {
      _id: { $in: due.map((c) => c.classPaymentRequestId) },
      status: ClassPaymentRequestStatus.ACTIVE,
      // Khoản vượt trần vừa được duyệt hôm nay cũng vừa có thông báo "khoản mới".
      'financialSnapshot.exceptionApprovedAt': { $not: { $gte: today } },
    });
    const visible = new Set(open.map(String));
    const byStudent = new Map<string, Charge[]>();
    for (const charge of due) {
      if (!visible.has(String(charge.classPaymentRequestId))) continue;
      const key = String(charge.studentId);
      byStudent.set(key, [...(byStudent.get(key) ?? []), charge]);
    }

    const recipients = await findStudentParentRecipients(this.users, [
      ...byStudent.keys(),
    ]);
    const withParent = new Set(
      recipients
        .filter((r) => r.userId !== r.studentId)
        .map((r) => r.studentId),
    );
    await this.notifications.createManyOnce(
      recipients
        .filter((r) => r.userId !== r.studentId || !withParent.has(r.studentId))
        .map(({ userId, studentId }) =>
          this.reminder(userId, studentId, byStudent.get(studentId)!, todayKey),
        ),
    );
  }

  private reminder(
    userId: string,
    studentId: string,
    charges: Charge[],
    todayKey: string,
  ): OnceNotification {
    const anyOverdue = charges.some((c) => vnDateKey(c.dueDate!) < todayKey);
    const title =
      charges.length > 1
        ? `Có ${charges.length} khoản học phí cần thanh toán`
        : REMINDERS.find(
            ({ overdueDays }) =>
              addDaysToDateKey(todayKey, -overdueDays) ===
              vnDateKey(charges[0].dueDate!),
          )!.title;
    return {
      dto: {
        userId,
        studentId,
        type: anyOverdue ? 'warning' : 'reminder',
        title,
        body: charges.map((c) => describe(c, userId === studentId)).join(' '),
        link: tuitionLink(
          studentId,
          charges.length === 1 ? String(charges[0]._id) : undefined,
        ),
      },
      dedupeKey: `payment:reminder:${studentId}:${todayKey}`,
    };
  }
}
