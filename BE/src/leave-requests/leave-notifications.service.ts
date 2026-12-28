import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AttendanceService } from '../attendance/attendance.service';
import {
  NotificationInput,
  NotificationsService,
} from '../notifications/notifications.service';
import { findStudentParentRecipients } from '../notifications/student-parent-recipients';
import { User, UserDocument } from '../users/schemas/user.schema';
import { formatVnDate, vnTimeKey } from '../utils/vn-time';
import type { LeaveRow } from './leave-lookup.service';
import type { LeaveRequestView } from './leave-requests.service';
import { LeaveStatus } from './schemas/leave-request.schema';

/** Đầu khoá chống trùng. Push nhận ra nhờ khoá này để không hiện tên học sinh, lý do. */
export const LEAVE_KEY_PREFIX = 'leave:';

const scheduleLink = (id: string) => `/(tabs)/schedule?leaveRequestId=${id}`;
const adminLink = (id: string) => `/(tabs)/admin/requests?leaveRequestId=${id}`;

const whenOf = (time: Date) => `${vnTimeKey(time)} ngày ${formatVnDate(time)}`;

/** Thông báo của đơn xin nghỉ. Lỗi chỉ ghi log, không làm hỏng việc gửi hay xử lý đơn. */
@Injectable()
export class LeaveNotificationsService {
  private readonly logger = new Logger(LeaveNotificationsService.name);

  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly notifications: NotificationsService,
    private readonly attendance: AttendanceService,
  ) {}

  /** Đơn mới: báo giáo viên của lớp và mọi admin. */
  async created(requests: LeaveRequestView[]): Promise<void> {
    await this.safely(async () => {
      const items = requests.map((r) => ({
        teacherId: r.teacher?._id,
        id: r._id,
        dedupeKey: `${LEAVE_KEY_PREFIX}${r._id}:new`,
        dto: {
          title: 'Đơn xin nghỉ mới',
          body: `Phụ huynh ${r.sender?.name ?? ''} xin cho ${this.subject(r)} nghỉ ${this.lessons(r)}.`,
          type: 'info',
        },
      }));
      await this.notifications.createManyOnce(
        items.flatMap(({ teacherId, id, dto, dedupeKey }) =>
          teacherId
            ? [
                {
                  dto: { ...dto, userId: teacherId, link: scheduleLink(id) },
                  dedupeKey,
                },
              ]
            : [],
        ),
      );
      await this.notifications.notifyAdminsMany(
        items.map(({ id, dto, dedupeKey }) => ({
          dto: { ...dto, link: adminLink(id) },
          dedupeKey,
        })),
      );
    });
  }

  /**
   * Kết quả đơn: báo mọi phụ huynh của em. Đơn bị từ chối thì nói rõ buổi nào tính là vắng, vì lúc
   * đơn còn chờ hệ thống chưa báo vắng.
   */
  async reviewed(leave: LeaveRow, view: LeaveRequestView): Promise<void> {
    await this.safely(async () => {
      const studentId = leave.studentId.toString();
      const about = `Đơn xin nghỉ ${this.lessons(view)} của ${this.subject(view)}`;
      const dto: NotificationInput =
        leave.status === LeaveStatus.Approved
          ? {
              title: 'Đơn xin nghỉ đã được duyệt',
              body: `${about} đã được duyệt.`,
              type: 'success',
            }
          : {
              title: 'Đơn xin nghỉ không được duyệt',
              body: [
                `${about} không được duyệt.`,
                `Lý do: ${leave.rejectReason}`,
                await this.absences(leave),
              ]
                .filter(Boolean)
                .join('\n'),
              type: 'warning',
            };
      const recipients = await findStudentParentRecipients(this.userModel, [
        studentId,
      ]);
      await this.notifications.createManyOnce(
        recipients
          .filter((r) => r.userId !== studentId)
          .map(({ userId }) => ({
            dto: { ...dto, userId, studentId, link: scheduleLink(view._id) },
            dedupeKey: `${LEAVE_KEY_PREFIX}${view._id}:result`,
          })),
      );
    });
  }

  private async absences(leave: LeaveRow): Promise<string> {
    const times = await this.attendance.absencesIn(leave);
    return times.length
      ? `Buổi ${times.map(whenOf).join(', ')} được tính là vắng.`
      : '';
  }

  private subject(r: LeaveRequestView): string {
    return `${r.student?.name ?? 'học sinh'} (lớp ${r.class?.name ?? ''})`;
  }

  private lessons({ lessons }: LeaveRequestView): string {
    const more = lessons.length - 1;
    return `buổi ${whenOf(lessons[0].startTime)}${more ? ` và ${more} buổi khác` : ''}`;
  }

  private async safely(send: () => Promise<void>): Promise<void> {
    try {
      await send();
    } catch (error) {
      this.logger.error(
        `Chưa gửi được thông báo đơn xin nghỉ: ${(error as Error).message}`,
      );
    }
  }
}
