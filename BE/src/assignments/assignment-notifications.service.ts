import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import { UserRole } from '../common/enums/role.enum';
import { toIdString } from '../common/authz';
import { NotificationsService } from '../notifications/notifications.service';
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

/** Khớp đúng 1 email, không phân biệt hoa thường, bỏ khoảng trắng 2 đầu. */
const emailPattern = (email: string) =>
  new RegExp(`^\\s*${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');

interface Recipient {
  userId: string;
  studentId: string;
}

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
  private async recipientsFor(studentIds: string[]): Promise<Recipient[]> {
    if (studentIds.length === 0) return [];
    const students = await this.userModel
      .find({ _id: { $in: studentIds.map((id) => new Types.ObjectId(id)) }, role: UserRole.Student })
      .select('email')
      .lean()
      .exec();
    const emailOf = new Map<string, string>();
    for (const s of students) {
      if (s.email) emailOf.set(s._id.toString(), s.email.toLowerCase().trim());
    }
    const parents = await this.userModel
      .find({
        role: UserRole.Parent,
        $or: [
          { childrenIds: { $in: studentIds } },
          // childEmail có thể lưu khác hoa thường / thừa khoảng trắng (AccessPolicy cũng chuẩn hoá)
          { childEmail: { $in: [...emailOf.values()].map(emailPattern) } },
        ],
      })
      .select('childrenIds childEmail')
      .lean()
      .exec();

    const out: Recipient[] = [];
    for (const s of students) {
      const studentId = s._id.toString();
      const email = emailOf.get(studentId);
      out.push({ userId: studentId, studentId });
      for (const p of parents) {
        const byId = (p.childrenIds ?? []).includes(studentId);
        const byEmail = !!email && p.childEmail?.toLowerCase().trim() === email;
        if (byId || byEmail) out.push({ userId: p._id.toString(), studentId });
      }
    }
    return out;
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
  private async classRecipients(classId: string): Promise<Recipient[]> {
    const cls = await this.classModel.findById(classId).select('studentIds').lean().exec();
    const studentIds = (cls?.studentIds ?? [])
      .map((id) => toIdString(id))
      .filter((id): id is string => !!id && Types.ObjectId.isValid(id));
    return this.recipientsFor([...new Set(studentIds)]);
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
