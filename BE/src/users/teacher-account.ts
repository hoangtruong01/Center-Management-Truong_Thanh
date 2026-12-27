import { BadRequestException, ConflictException } from '@nestjs/common';
import { Model } from 'mongoose';
import { assertNotArchived } from '../common/archive/archive';
import { isObjectIdString, toIdString } from '../common/authz';
import { UserStatus } from '../common/enums/user-status.enum';
import { UserRole } from '../common/enums/role.enum';
import type { UserDocument } from './schemas/user.schema';

/** Chỉ phân công được tài khoản giáo viên chưa lưu trữ cho lớp và buổi học (DAT-11). */
export async function assertTeacherAccount(
  users: Model<UserDocument>,
  userId: string,
): Promise<void> {
  const teacher = await users
    .findOne({ _id: userId, role: UserRole.Teacher })
    .select('archivedAt')
    .lean()
    .exec();
  if (!teacher) {
    throw new BadRequestException({
      statusCode: 400,
      code: 'INVALID_TEACHER',
      message: 'Người được chọn không phải là giáo viên',
    });
  }
  assertNotArchived('user', teacher);
}

/** Trước khi khôi phục hoặc bật lại lớp: giáo viên của lớp phải còn đăng nhập được. */
export async function assertClassTeacherUsable(
  users: Model<UserDocument>,
  teacherId: unknown,
): Promise<void> {
  const id = toIdString(teacherId);
  if (!id || !isObjectIdString(id)) return;
  const teacher = await users
    .findById(id)
    .select('name status archivedAt')
    .lean()
    .exec();
  if (!teacher) return;
  if (!teacher.archivedAt && teacher.status !== UserStatus.Locked) return;
  throw new ConflictException({
    statusCode: 409,
    code: 'CLASS_TEACHER_UNAVAILABLE',
    message: `Tài khoản giáo viên ${teacher.name} đã bị ${teacher.archivedAt ? 'lưu trữ' : 'khoá'}. Hãy đổi giáo viên cho lớp trước, hoặc mở lại tài khoản này.`,
    teacher: { _id: id, name: teacher.name },
  });
}
