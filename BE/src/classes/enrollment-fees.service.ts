import { createHash } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { assertNotArchived } from '../common/archive/archive';
import { idIn, idVariants, isObjectIdString } from '../common/authz';
import {
  EnrollmentChargesService,
  type FeeClass,
  type JoinCharge,
  type LeaveAction,
  type LeaveCharge,
  type LeaveChoice,
  type PlannedCharge,
  cashPending,
  enrollmentRowOf,
  policyOf,
} from '../payment-requests/enrollment-charges.service';
import { chargeConflict } from '../payment-requests/payment-requests.service';
import { TuitionNoticesService } from '../payment-requests/tuition-notices.service';
import { PaymentsService } from '../payments/payments.service';
import { reactivateStudents } from '../users/learning-status';
import { User, type UserDocument } from '../users/schemas/user.schema';
import { isDuplicateKeyError } from '../utils/mongo-errors';
import { addDaysToDateKey, vnDateKey, vnDateTime } from '../utils/vn-time';
import {
  ClassEntity,
  ClassDocument,
  type MidTermFeePolicy,
} from './schemas/class.schema';
import {
  EnrollmentHistory,
  EnrollmentHistoryDocument,
  type LeaveReason,
} from './schemas/enrollment-history.schema';

export interface FeeResult {
  createdCount: number;
  total: number;
}

export interface LeaveResult {
  enrollmentId: string;
  leftAt: Date;
  /** Số khoản đã huỷ hoặc đổi số tiền. */
  changedCharges: number;
  cancelledPayments: number;
  /** Số còn phải đóng của lớp này. */
  remainingTotal: number;
}

interface LeaveInput {
  classId: string;
  studentId: string;
  /** YYYY-MM-DD, bỏ trống là hôm nay. */
  leftAt?: string;
  reason: LeaveReason;
  note?: string;
  choices?: LeaveChoice[];
  adminId?: string;
  /** Chuyển lớp đã có thông báo riêng: chỉ báo thêm khi có khoản chưa đóng. */
  transfer?: boolean;
}

const FEE_CLASS_FIELDS = '+enrollments +midTermFeePolicy';
const LEAVE_HOLD_MS = 60_000;

/** Chuỗi YYYY-MM-DD có phải một ngày có thật không. */
export const isRealDay = (day: string) =>
  !Number.isNaN(Date.parse(day)) && addDaysToDateKey(day, 0) === day;

/** Thời điểm rời lớp hoặc đổi trạng thái: hôm nay thì lấy lúc này, ngày đã qua thì cuối ngày đó. */
export const leaveInstant = (day: string): Date =>
  day === vnDateKey(new Date()) ? new Date() : vnDateTime(day, '23:59');

/** Dòng lịch sử cố định theo lần học, nên rời lớp dở dang rồi làm lại vẫn là một dòng. */
const historyIdOf = (
  classId: string,
  studentId: string,
  joinedAt: Date | null,
  nth: number,
) =>
  new Types.ObjectId(
    createHash('sha1')
      .update(`${classId}|${studentId}|${joinedAt ? +joinedAt : ''}|${nth}`)
      .digest('hex')
      .slice(0, 24),
  );

const notInClass = () =>
  new ConflictException({
    statusCode: 409,
    code: 'STUDENT_NOT_IN_CLASS',
    message: 'Học sinh không còn trong lớp này. Hãy tải lại danh sách.',
  });

export const dateInvalid = (message: string) =>
  new BadRequestException({
    statusCode: 400,
    code: 'LEAVE_DATE_INVALID',
    message,
  });

/**
 * FIN-05: học phí và lịch sử khi học sinh vào, rời lớp. Dùng chung cho mọi đường thêm và bớt học
 * sinh. Không có transaction nên các bước đều chạy lại được.
 */
@Injectable()
export class EnrollmentFeesService {
  constructor(
    @InjectModel(ClassEntity.name)
    private readonly classes: Model<ClassDocument>,
    @InjectModel(EnrollmentHistory.name)
    private readonly history: Model<EnrollmentHistoryDocument>,
    private readonly charges: EnrollmentChargesService,
    private readonly payments: PaymentsService,
    private readonly notices: TuitionNoticesService,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
  ) {}

  private async feeClass(classId: string): Promise<FeeClass> {
    const cls = isObjectIdString(classId)
      ? await this.classes
          .findById(classId)
          .select(FEE_CLASS_FIELDS)
          .lean<FeeClass & { archivedAt?: Date | null }>()
      : null;
    if (!cls) throw new NotFoundException('Không tìm thấy lớp học');
    assertNotArchived('class', cls);
    return cls;
  }

  // ==================== VÀO LỚP ====================

  async previewJoin(
    classId: string,
    studentId: string,
    asked?: MidTermFeePolicy,
  ): Promise<{
    policy: MidTermFeePolicy;
    classPolicy: MidTermFeePolicy;
    total: number;
    charges: JoinCharge[];
  }> {
    const cls = await this.feeClass(classId);
    const classPolicy = policyOf(cls);
    const policy = asked ?? classPolicy;
    const charges = await this.charges.previewJoin(cls, studentId, policy);
    return {
      policy,
      classPolicy,
      total: charges.reduce((sum, c) => sum + c.finalAmount, 0),
      charges,
    };
  }

  /**
   * Tạo khoản thu cho mọi em vừa vào lớp mà chưa tạo xong, kể cả em của lần gọi trước bị dừng giữa
   * chừng. Trả kết quả theo từng em.
   */
  async settleJoins(
    classId: string,
    { transfer = false }: { transfer?: boolean } = {},
  ): Promise<Map<string, FeeResult>> {
    const cls = await this.classes
      .findById(classId)
      .select(FEE_CLASS_FIELDS)
      .lean<FeeClass>();
    const joiners = (cls?.enrollments ?? [])
      .filter((row) => row.feePending && idIn(cls!.studentIds, row.studentId))
      .map((row) => ({
        studentId: String(row.studentId),
        joinedAt: row.enrolledAt,
        policy: policyOf(cls!, row),
      }));
    if (!cls || joiners.length === 0) return new Map();

    await reactivateStudents(this.users, joiners);
    const created = await this.charges.createForJoiners(cls, joiners);
    await this.notices.studentsJoined(
      cls,
      joiners
        .map((j) => ({ ...j, charges: created.get(j.studentId)! }))
        .filter((j) => !transfer || j.charges.length > 0),
    );
    await this.classes.collection.updateOne(
      { _id: cls._id },
      { $unset: { 'enrollments.$[done].feePending': 1 } },
      {
        arrayFilters: [
          {
            'done.studentId': {
              $in: joiners.map((j) => new Types.ObjectId(j.studentId)),
            },
            'done.enrolledAt': { $in: joiners.map((j) => j.joinedAt) },
          },
        ],
      },
    );
    return new Map(
      [...created].map(([studentId, list]) => [
        studentId,
        {
          createdCount: list.length,
          total: list.reduce((sum, c) => sum + c.finalAmount, 0),
        },
      ]),
    );
  }

  /** Em được gỡ khỏi lớp vừa vào vì lần chuyển lớp không thành: huỷ khoản thu đã kịp tạo. */
  async undoJoin(classId: string, studentId: string): Promise<void> {
    const cls = await this.classes
      .findById(classId)
      .select(FEE_CLASS_FIELDS)
      .lean<FeeClass>();
    const row = cls && enrollmentRowOf(cls, studentId);
    if (!row) return;
    const cancelled = await this.charges.undoJoin(
      classId,
      studentId,
      row.enrolledAt,
    );
    await this.payments.closeStalePayments(cancelled, { classId });
  }

  // ==================== RỜI LỚP ====================

  /** Chặn trước khi gỡ: các em này có khoản của lớp đang chờ xác nhận tiền mặt. */
  async assertNoCashPending(
    classId: string,
    studentIds: string[],
  ): Promise<void> {
    for (const studentId of studentIds) {
      const ids = await this.charges.chargeIds(classId, studentId);
      if ((await this.payments.awaitingCash(ids)).size > 0) throw cashPending();
    }
  }

  async previewLeave(
    classId: string,
    studentId: string,
    leftAt?: string,
  ): Promise<{
    blocked: boolean;
    unpaid: LeaveCharge[];
    remainingTotal: number;
  }> {
    const cls = await this.feeClass(classId);
    if (!idIn(cls.studentIds, studentId)) throw notInClass();
    const items = await this.plan(
      cls,
      studentId,
      this.leaveDay(cls, studentId, leftAt),
    );
    const unpaid = items.map((item) => item.view);
    return {
      blocked: unpaid.some((c) => c.blockedReason !== null),
      unpaid,
      remainingTotal: unpaid.reduce(
        (sum, c) => sum + c.amounts[c.defaultAction],
        0,
      ),
    };
  }

  /** Ngày rời lớp đã kiểm, YYYY-MM-DD. */
  private leaveDay(cls: FeeClass, studentId: string, leftAt?: string): string {
    const today = vnDateKey(new Date());
    const leftDay = leftAt ?? today;
    if (!isRealDay(leftDay)) {
      throw dateInvalid('Ngày rời lớp không hợp lệ');
    }
    if (leftDay > today) {
      throw dateInvalid('Ngày rời lớp không được ở tương lai');
    }
    const joinedAt = enrollmentRowOf(cls, studentId)?.enrolledAt;
    if (joinedAt && leftDay < vnDateKey(joinedAt)) {
      throw dateInvalid('Ngày rời lớp không được trước ngày vào lớp');
    }
    return leftDay;
  }

  private async plan(
    cls: FeeClass,
    studentId: string,
    leftDay: string,
  ): Promise<PlannedCharge[]> {
    const items = await this.charges.planLeave(cls, studentId, leftDay);
    const cash = await this.payments.awaitingCash(
      items.map((i) => i.view.studentPaymentRequestId),
    );
    for (const { view } of items) {
      if (cash.has(view.studentPaymentRequestId)) {
        view.blockedReason = 'CASH_PENDING';
      }
    }
    return items;
  }

  /**
   * Kiểm trước khi rời nhiều lớp: ngày, tiền mặt đang chờ và các lựa chọn của lớp này. Không ghi gì.
   * Trả các lựa chọn thuộc lớp này.
   */
  async checkLeave(
    { classId, studentId, leftAt }: LeaveInput,
    choices: LeaveChoice[],
  ): Promise<LeaveChoice[]> {
    const cls = await this.feeClass(classId);
    const leftDay = this.leaveDay(cls, studentId, leftAt);
    const items = await this.plan(cls, studentId, leftDay);
    if (items.some((i) => i.view.blockedReason)) throw cashPending();
    const ids = new Set(items.map((i) => i.view.studentPaymentRequestId));
    const own = choices.filter((c) =>
      ids.has(c.studentPaymentRequestId.toLowerCase()),
    );
    this.charges.resolveChoices(items, own);
    return own;
  }

  /** Lựa chọn không thuộc lớp nào đang học: chỉ nhận khoản của lớp đã rời ở lần gọi trước. */
  async assertChoicesSettled(
    choices: LeaveChoice[],
    studentId: string,
    currentClassIds: Types.ObjectId[],
  ): Promise<void> {
    if (choices.length === 0) return;
    const settled = await this.charges.allFromLeftClasses(
      choices.map((c) => c.studentPaymentRequestId),
      studentId,
      currentClassIds,
    );
    if (!settled) throw chargeConflict('CHARGE_CHANGED');
  }

  /** POST /classes/:id/students/:studentId/leave */
  async leaveClass(
    input: LeaveInput,
    pull: () => Promise<boolean>,
  ): Promise<LeaveResult> {
    const result = await this.leave(input, pull);
    if (!result) throw notInClass();
    return result;
  }

  /**
   * Xử lý khoản chưa đóng, ghi lịch sử rồi mới gỡ em khỏi lớp bằng `pull` (true nếu chính lần gọi
   * này gỡ). Bước gỡ là bước quyết định: gỡ không được thì trả khoản thu về như cũ và trả null.
   * Dừng giữa chừng trước bước gỡ thì em còn trong lớp, gọi lại sẽ làm nốt.
   */
  async leave(
    input: LeaveInput,
    pull: () => Promise<boolean>,
  ): Promise<LeaveResult | null> {
    const { classId, studentId, adminId } = input;
    let cls = await this.feeClass(classId);
    if (!idIn(cls.studentIds, studentId)) return null;
    if (enrollmentRowOf(cls, studentId)?.feePending) {
      // Khoản thu lúc vào lớp chưa tạo xong: làm nốt để không còn khoản nào tạo ra sau khi rời.
      await this.settleJoins(classId);
      cls = await this.feeClass(classId);
      if (!idIn(cls.studentIds, studentId)) return null;
    }
    const leftDay = this.leaveDay(cls, studentId, input.leftAt);
    const joinedRow = enrollmentRowOf(cls, studentId);
    const joinedAt = joinedRow?.enrolledAt ?? null;
    // Dữ liệu cũ không có ngày vào thì nhiều lần học cùng là null: đếm thêm cho khỏi trùng.
    const historyId = historyIdOf(
      classId,
      studentId,
      joinedAt,
      await this.history.countDocuments({
        classId: cls._id,
        studentId: new Types.ObjectId(studentId),
        joinedAt,
        done: true,
      }),
    );
    const operationId = new Types.ObjectId();
    const record = {
      classId: cls._id,
      studentId: new Types.ObjectId(studentId),
      className: cls.name,
      subject: cls.subject,
      joinedAt,
      joinedAtSource: joinedRow?.enrolledAtSource,
      leftAt: leaveInstant(leftDay),
      reason: input.reason,
      note: input.note,
      by: adminId ? new Types.ObjectId(adminId) : undefined,
      operationId,
    };

    if (!(await this.claimHistory(historyId, record))) {
      throw chargeConflict('CHARGE_CHANGED');
    }
    const mine = { _id: historyId, operationId, done: false };
    let settled: Awaited<ReturnType<typeof this.settleLeave>>;
    try {
      settled = await this.settleLeave(cls, input, leftDay, pull);
    } catch (error) {
      // Câu gỡ có thể đã chạy mà mất phản hồi: chỉ bỏ dòng lịch sử khi chắc em còn trong lớp.
      if (await this.isMember(classId, studentId).catch(() => false)) {
        await this.history.deleteOne(mine);
      }
      throw error;
    }
    if (!settled) {
      await this.history.deleteOne(mine);
      return null;
    }
    const { chosen, changedCharges, cancelledPayments } = settled;
    await this.history.updateOne(
      { _id: historyId },
      { $set: { ...record, done: true }, $unset: { busyUntil: 1 } },
      { upsert: true },
    );

    const remaining = chosen
      .filter((c) => c.visibleToFamily)
      .map((c) => ({
        id: c.view.studentPaymentRequestId,
        dueDate: c.view.dueDate,
        title: c.view.title,
        cancelled: c.action === 'cancel',
        amount: c.view.amounts[c.action],
      }));
    if (!input.transfer || remaining.length > 0) {
      await this.notices.studentLeft(
        { className: cls.name, studentId, historyId, leftDay },
        remaining,
      );
    }
    return {
      enrollmentId: String(historyId),
      leftAt: record.leftAt,
      changedCharges,
      cancelledPayments,
      remainingTotal: chosen.reduce(
        (sum, c) => sum + c.view.amounts[c.action],
        0,
      ),
    };
  }

  /** Khớp cả dữ liệu cũ lưu id dạng chuỗi. */
  private isMember(classId: string, studentId: string) {
    return this.classes.collection.findOne({
      _id: new Types.ObjectId(classId),
      studentIds: { $in: idVariants(studentId) },
    });
  }

  /** Đổi khoản thu rồi gỡ em. Lỗi mà em còn trong lớp thì trả khoản về như cũ. */
  private async settleLeave(
    cls: FeeClass,
    { classId, studentId, adminId, choices }: LeaveInput,
    leftDay: string,
    pull: () => Promise<boolean>,
  ): Promise<{
    chosen: Array<PlannedCharge & { action: LeaveAction }>;
    changedCharges: number;
    cancelledPayments: number;
  } | null> {
    // Lần rời khác có thể vừa xong ngay trước khi giữ được lượt.
    if (!(await this.isMember(classId, studentId))) return null;
    const items = await this.plan(cls, studentId, leftDay);
    if (items.some((i) => i.view.blockedReason)) throw cashPending();
    const chosen = this.charges.resolveChoices(items, choices);
    const chargeIds = items.map((i) => i.view.studentPaymentRequestId);

    // Link vừa được trả mà webhook chưa tới: ghi nhận tiền trước, admin xem lại rồi mới cho rời.
    if (await this.payments.recordPaidLinks(chargeIds)) {
      throw chargeConflict('CHARGE_CHANGED');
    }

    const applied = await this.charges.applyLeave(chosen, leftDay, adminId);
    try {
      // Yêu cầu tiền mặt vừa tạo xong ngay trước khi khoản bị đổi.
      if ((await this.payments.awaitingCash(chargeIds)).size > 0) {
        throw cashPending();
      }
      // Mọi khoản của em ở lớp, để lần làm lại dọn được cả phần lần trước đã đổi.
      const all = await this.charges.chargeIds(classId, studentId);
      const cancelledPayments = await this.payments.closeStalePayments(all, {
        classId,
        adminId,
      });
      await this.charges.recompute(all);
      if (await pull()) {
        return { chosen, changedCharges: applied.length, cancelledPayments };
      }
      await this.charges.revertLeave(applied);
      return null;
    } catch (error) {
      // Không đọc lại được thì để nguyên, gọi lại sẽ làm nốt.
      if (await this.isMember(classId, studentId).catch(() => null)) {
        await this.charges.revertLeave(applied);
      }
      throw error;
    }
  }

  /**
   * Giữ lượt cho rời lớp của lần học này. false khi thao tác khác đang làm hoặc đã làm xong. Lượt tự
   * hết hạn để lần bị dừng giữa chừng không khoá em lại.
   */
  private async claimHistory(
    _id: Types.ObjectId,
    record: Partial<EnrollmentHistory>,
  ): Promise<boolean> {
    const now = Date.now();
    try {
      await this.history.updateOne(
        { _id, done: false, busyUntil: { $not: { $gt: new Date(now) } } },
        { $set: { ...record, busyUntil: new Date(now + LEAVE_HOLD_MS) } },
        { upsert: true },
      );
      return true;
    } catch (error) {
      if (isDuplicateKeyError(error)) return false;
      throw error;
    }
  }
}
