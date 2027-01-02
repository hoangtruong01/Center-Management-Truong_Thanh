import { Model, Types } from 'mongoose';
import type { LearningStatus, User, UserDocument } from './schemas/user.schema';
import { LEARNING_STATUSES } from './schemas/user.schema';

/** Các trạng thái không còn học. Tài khoản thiếu `learningStatus` coi là đang học. */
export const NOT_STUDYING = LEARNING_STATUSES.filter((s) => s !== 'active');

/** Đã rời trung tâm. Bảo lưu không tính vì em còn quay lại. */
export const FINISHED_STUDYING: LearningStatus[] = ['left', 'graduated'];

export interface LearningStatusView {
  learningStatus: LearningStatus;
  learningStatusAt: Date | null;
  expectedReturnAt: Date | null;
}

type WithLearning = Partial<
  Pick<User, 'learningStatus' | 'learningStatusAt' | 'expectedReturnAt'>
>;

/** Ba trường trạng thái học tập trả ra API. Không có lý do hay ghi chú. */
export const learningStatusOf = (user: WithLearning): LearningStatusView => ({
  learningStatus: user.learningStatus ?? 'active',
  learningStatusAt: user.learningStatusAt ?? null,
  expectedReturnAt: user.expectedReturnAt ?? null,
});

/** Điều kiện lọc theo trạng thái học tập. */
export const learningStatusFilter = (status: LearningStatus) => ({
  learningStatus: status === 'active' ? { $nin: NOT_STUDYING } : status,
});

/** ACC-06: em đang bảo lưu, đã nghỉ hoặc đã tốt nghiệp vừa vào lớp thì về đang học. */
export async function reactivateStudents(
  users: Model<UserDocument>,
  joiners: Array<{ studentId: string; joinedAt: Date }>,
): Promise<void> {
  if (joiners.length === 0) return;
  await users.bulkWrite(
    joiners.map(({ studentId, joinedAt }) => ({
      updateOne: {
        filter: {
          _id: new Types.ObjectId(studentId),
          learningStatus: { $in: NOT_STUDYING },
          // Chỉ tính lần vào lớp sau khi đổi trạng thái.
          learningStatusAt: { $lte: joinedAt },
        },
        update: {
          $set: { learningStatus: 'active', learningStatusAt: joinedAt },
          $unset: { expectedReturnAt: 1 },
          $push: {
            learningStatusHistory: {
              status: 'active',
              at: joinedAt,
              recordedAt: new Date(),
            },
          },
        },
      },
    })),
  );
}
