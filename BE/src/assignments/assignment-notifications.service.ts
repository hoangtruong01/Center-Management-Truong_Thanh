import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import { toIdString } from '../common/authz';
import { NotificationsService } from '../notifications/notifications.service';
import {
  findClassRecipients,
  findStudentParentRecipients,
  type StudentParentRecipient,
} from '../notifications/student-parent-recipients';
import { vnDateKey, vnTimeKey } from '../utils/vn-time';

/** Màn hình bài tập trên app; lưu vào Notification.link và data.route của push. */
export const assignmentLink = (assignmentId: string) => `/assignments/${assignmentId}`;

export const assignmentNotificationKey = {
  /** Mỗi người nhận 1 lần cho mỗi học sinh (phụ huynh 2 con cùng lớp nhận 2 thông báo). */
  newAssignment: (assignmentId: string, studentId: string) =>
    `assignment:new:${assignmentId}:${studentId}`,
  /** Đổi hạn nộp: mỗi hạn mới 1 lần cho mỗi học sinh (đổi lại hạn cũ vẫn báo vì khác lần trước). */
  dueChanged: (assignmentId: string, dueDate: Date, studentId: string) =>
    `assignment:due:${assignmentId}:${dueDate.toISOString()}:${studentId}`,
  /** Lần chấm đầu: grade:<submissionId>. Chấm lại: thêm thời điểm chấm. */
  graded: (submissionId: string, regradedAt?: Date) =>
    regradedAt
      ? `grade:${submissionId}:${regradedAt.toISOString()}`
      : `grade:${submissionId}`,
};

/** "dd/MM HH:mm" theo giờ Việt Nam. */
export function formatVnDueDate(input: Date | string): string {
  const [, month, day] = vnDateKey(input).split('-');
  return `${day}/${month} ${vnTimeKey(input)}`;
}

type Recipient = StudentParentRecipient;

/**
 * Thông báo bài tập cho học sinh và phụ huynh: bài tập mới, bài đã được chấm.
 * Lỗi gửi thông báo chỉ ghi log, không làm hỏng việc tạo bài tập hay chấm bài.
 * Nội dung không ghi điểm để màn hình khoá không lộ điểm.
 */
@Injectable()
export class AssignmentNotificationsService {
  private readonly logger = new Logger(AssignmentNotificationsService.name);

  constructor(
    @InjectModel(ClassEntity.name)
    private readonly classModel: Model<ClassDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly notifications: NotificationsService,
  ) {}

  /** Mỗi học sinh kèm phụ huynh của em (theo childrenIds hoặc childEmail). */
  private recipientsFor(studentIds: string[]): Promise<Recipient[]> {
    return findStudentParentRecipients(this.userModel, studentIds);
  }

  /** Gửi cho từng người, lỗi người này không chặn người khác. Trả số thông báo tạo mới. */
  private async sendAll(
    recipients: Recipient[],
    content: { title: string; body: string; type: string; link: string },
    keyFor: (r: Recipient) => string,
  ): Promise<number> {
    let created = 0;
    for (const r of recipients) {
      try {
        const ok = await this.notifications.createOnce(
          { ...content, userId: r.userId, studentId: r.studentId },
          keyFor(r),
        );
        if (ok) created++;
      } catch (error) {
        this.logger.warn(
          `Không tạo được thông báo ${keyFor(r)} cho ${r.userId}: ${(error as Error).message}`,
        );
      }
    }
    return created;
  }

  /** Học sinh của lớp kèm phụ huynh. */
  private classRecipients(classId: string): Promise<Recipient[]> {
    return findClassRecipients(this.classModel, this.userModel, classId);
  }

  /** Bài tập mới: báo học sinh trong lớp và phụ huynh của các em. */
  async notifyNewAssignment(assignment: {
    _id: unknown;
    title: string;
    classId: unknown;
    dueDate: Date | string;
  }): Promise<number> {
    try {
      const assignmentId = toIdString(assignment._id);
      const classId = toIdString(assignment.classId);
      if (!assignmentId || !classId) return 0;
      const recipients = await this.classRecipients(classId);
      return await this.sendAll(
        recipients,
        {
          title: 'Bài tập mới',
          body: `Bài tập mới: ${assignment.title}, hạn ${formatVnDueDate(assignment.dueDate)}`,
          type: 'assignment',
          link: assignmentLink(assignmentId),
        },
        (r) => assignmentNotificationKey.newAssignment(assignmentId, r.studentId),
      );
    } catch (error) {
      this.logger.warn(`Không gửi được thông báo bài tập mới: ${(error as Error).message}`);
      return 0;
    }
  }

  /** Đổi hạn nộp: báo học sinh trong lớp và phụ huynh. Không ghi điểm trong nội dung. */
  async notifyDueDateChanged(assignment: {
    _id: unknown;
    title: string;
    classId: unknown;
    dueDate: Date | string;
  }): Promise<number> {
    try {
      const assignmentId = toIdString(assignment._id);
      const classId = toIdString(assignment.classId);
      if (!assignmentId || !classId) return 0;
      const due = new Date(assignment.dueDate);
      const recipients = await this.classRecipients(classId);
      return await this.sendAll(
        recipients,
        {
          title: 'Đổi hạn nộp bài',
          body: `${assignment.title}: hạn nộp mới ${formatVnDueDate(due)}`,
          type: 'assignment',
          link: assignmentLink(assignmentId),
        },
        (r) => assignmentNotificationKey.dueChanged(assignmentId, due, r.studentId),
      );
    } catch (error) {
      this.logger.warn(`Không gửi được thông báo đổi hạn nộp: ${(error as Error).message}`);
      return 0;
    }
  }

  /**
   * Bài đã được chấm: báo học sinh và phụ huynh. Không ghi điểm trong nội dung.
   * regradedAt: thời điểm chấm lại (bỏ trống ở lần chấm đầu).
   */
  async notifyGraded(input: {
    assignmentId: unknown;
    assignmentTitle: string;
    submissionId: unknown;
    studentId: unknown;
    regradedAt?: Date;
  }): Promise<number> {
    try {
      const assignmentId = toIdString(input.assignmentId);
      const submissionId = toIdString(input.submissionId);
      const studentId = toIdString(input.studentId);
      if (!assignmentId || !submissionId || !studentId || !Types.ObjectId.isValid(studentId)) {
        return 0;
      }
      const recipients = await this.recipientsFor([studentId]);
      return await this.sendAll(
        recipients,
        {
          title: 'Bài đã được chấm',
          body: `${input.assignmentTitle} đã được chấm`,
          type: 'grade',
          link: assignmentLink(assignmentId),
        },
        () => assignmentNotificationKey.graded(submissionId, input.regradedAt),
      );
    } catch (error) {
      this.logger.warn(`Không gửi được thông báo chấm bài: ${(error as Error).message}`);
      return 0;
    }
  }
}
