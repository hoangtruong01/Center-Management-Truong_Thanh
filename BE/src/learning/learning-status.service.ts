import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import {
  dateInvalid,
  isRealDay,
  leaveInstant,
} from '../classes/enrollment-fees.service';
import {
  type ClassLeavePreview,
  ClassesService,
} from '../classes/classes.service';
import { assertNotArchived } from '../common/archive/archive';
import { NOT_FOUND_MESSAGE, isObjectIdString } from '../common/authz';
import { UserRole } from '../common/enums/role.enum';
import {
  type LearningStatusView,
  learningStatusOf,
} from '../users/learning-status';
import {
  type LearningStatusEntry,
  User,
  type UserDocument,
} from '../users/schemas/user.schema';
import { vnDateKey } from '../utils/vn-time';
import type { ChangeLearningStatusDto } from './dto/learning.dto';

export type ChangeStatusResult = LearningStatusView & {
  leftClasses: Array<{
    classId: string;
    className: string;
    enrollmentId: string;
  }>;
  changedCharges: number;
  cancelledPayments: number;
  /** Số còn phải đóng của các lớp vừa rời. */
  remainingTotal: number;
};

const SAVE_ATTEMPTS = 5;

/** ACC-06: bảo lưu, nghỉ học, tốt nghiệp, học lại. Tách biệt với khoá tài khoản. */
@Injectable()
export class LearningStatusService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly classes: ClassesService,
  ) {}

  private async student(id: string, fields = ''): Promise<UserDocument> {
    const user = isObjectIdString(id)
      ? await this.users
          .findOne({ _id: id, role: UserRole.Student })
          .select(fields)
      : null;
    if (!user) throw new NotFoundException(NOT_FOUND_MESSAGE);
    return user;
  }

  /** GET /users/:id/leave-preview */
  async previewLeave(id: string, leftAt?: string): Promise<ClassLeavePreview> {
    await this.student(id);
    return this.classes.previewLeaveAll(id.toLowerCase(), leftAt);
  }

  /**
   * PATCH /users/:id/learning-status. Rời các lớp trước, đổi trạng thái sau: dừng giữa chừng thì
   * gọi lại chỉ làm nốt phần còn lại.
   */
  async change(
    id: string,
    dto: ChangeLearningStatusDto,
    adminId: string,
  ): Promise<ChangeStatusResult> {
    const { status, effectiveAt, reason, note } = dto;
    assertNotArchived('user', await this.student(id));
    const returnDay = status === 'paused' ? dto.expectedReturnAt : undefined;
    if (!isRealDay(effectiveAt)) {
      throw dateInvalid('Ngày áp dụng không hợp lệ');
    }
    if (effectiveAt > vnDateKey(new Date())) {
      throw dateInvalid('Ngày áp dụng không được ở tương lai');
    }
    if (returnDay) {
      if (!isRealDay(returnDay)) {
        throw dateInvalid('Ngày dự kiến học lại không hợp lệ');
      }
      if (returnDay <= effectiveAt) {
        throw dateInvalid('Ngày dự kiến học lại phải sau ngày áp dụng');
      }
    }

    const left =
      status === 'active'
        ? []
        : await this.classes.leaveAll(
            {
              studentId: id.toLowerCase(),
              leftAt: effectiveAt,
              reason: reason ?? 'other',
              note: reason ? note : (note ?? 'Hoàn thành khoá học'),
              adminId,
            },
            dto.charges,
          );
    const view = await this.save(id, {
      status,
      at: leaveInstant(effectiveAt),
      reason,
      note,
      // 00:00 UTC của ngày đó: đọc theo giờ VN hay theo chuỗi đều ra đúng ngày.
      expectedReturnAt: returnDay ? new Date(returnDay) : undefined,
      by: new Types.ObjectId(adminId),
      recordedAt: new Date(),
    });
    return {
      ...view,
      leftClasses: left.map(({ classId, className, enrollmentId }) => ({
        classId,
        className,
        enrollmentId,
      })),
      changedCharges: left.reduce((sum, c) => sum + c.changedCharges, 0),
      cancelledPayments: left.reduce((sum, c) => sum + c.cancelledPayments, 0),
      remainingTotal: left.reduce((sum, c) => sum + c.remainingTotal, 0),
    };
  }

  /** Ghi trạng thái và một dòng lịch sử. Gửi lại y như dòng cuối thì không ghi thêm. */
  private async save(
    id: string,
    entry: LearningStatusEntry,
  ): Promise<LearningStatusView> {
    for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt++) {
      const user = await this.student(id, '+learningStatusHistory');
      const history = user.learningStatusHistory ?? [];
      const last = history[history.length - 1];
      const unchanged = last
        ? sameEntry(last, entry)
        : entry.status === 'active';
      if (unchanged) return learningStatusOf(user);
      const updated = await this.users.findOneAndUpdate(
        {
          _id: user._id,
          // Chưa ai ghi thêm dòng nào từ lúc đọc.
          [`learningStatusHistory.${history.length}`]: { $exists: false },
        } as FilterQuery<UserDocument>,
        {
          $set: {
            learningStatus: entry.status,
            learningStatusAt: entry.at,
            ...(entry.expectedReturnAt
              ? { expectedReturnAt: entry.expectedReturnAt }
              : {}),
          },
          ...(entry.expectedReturnAt
            ? {}
            : { $unset: { expectedReturnAt: 1 } }),
          $push: { learningStatusHistory: entry },
        },
        { new: true },
      );
      if (updated) return learningStatusOf(updated);
    }
    throw new ConflictException(
      'Trạng thái của học sinh đang được người khác sửa. Hãy tải lại.',
    );
  }
}

function sameEntry(a: LearningStatusEntry, b: LearningStatusEntry): boolean {
  // Đang học rồi thì đổi sang đang học lần nữa không có gì mới.
  if (a.status === 'active' && b.status === 'active') return true;
  return (
    a.status === b.status &&
    vnDateKey(a.at) === vnDateKey(b.at) &&
    +(a.expectedReturnAt ?? 0) === +(b.expectedReturnAt ?? 0) &&
    (a.reason ?? null) === (b.reason ?? null) &&
    (a.note ?? null) === (b.note ?? null)
  );
}
