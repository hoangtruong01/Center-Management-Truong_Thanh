import { Model, Types } from 'mongoose';
import type { ClassDocument } from '../classes/schemas/class.schema';
import type { UserDocument } from '../users/schemas/user.schema';
import { UserRole } from '../common/enums/role.enum';
import { toIdString } from '../common/authz';

/** Một người nhận thông báo, kèm học sinh mà thông báo nói tới. */
export interface StudentParentRecipient {
  userId: string;
  studentId: string;
}

/** Khớp đúng 1 email, không phân biệt hoa thường, bỏ khoảng trắng 2 đầu. */
const emailPattern = (email: string) =>
  new RegExp(`^\\s*${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');

/**
 * Mỗi học sinh kèm phụ huynh của em (theo childrenIds hoặc childEmail, như AccessPolicy).
 * Phụ huynh có 2 con trong danh sách thì xuất hiện 2 lần, mỗi lần với một studentId.
 */
export async function findStudentParentRecipients(
  userModel: Model<UserDocument>,
  studentIds: string[],
): Promise<StudentParentRecipient[]> {
  if (studentIds.length === 0) return [];
  const students = await userModel
    .find({
      _id: { $in: studentIds.map((id) => new Types.ObjectId(id)) },
      role: UserRole.Student,
    })
    .select('email')
    .lean()
    .exec();
  const emailOf = new Map<string, string>();
  for (const s of students) {
    if (s.email) emailOf.set(s._id.toString(), s.email.toLowerCase().trim());
  }
  const parents = await userModel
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

  const out: StudentParentRecipient[] = [];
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

/** Học sinh của lớp (bỏ id hỏng, bỏ trùng) kèm phụ huynh. */
export async function findClassRecipients(
  classModel: Model<ClassDocument>,
  userModel: Model<UserDocument>,
  classId: string,
): Promise<StudentParentRecipient[]> {
  const cls = await classModel.findById(classId).select('studentIds').lean().exec();
  const studentIds = (cls?.studentIds ?? [])
    .map((id) => toIdString(id))
    .filter((id): id is string => !!id && Types.ObjectId.isValid(id));
  return findStudentParentRecipients(userModel, [...new Set(studentIds)]);
}
