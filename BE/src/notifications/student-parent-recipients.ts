import { Model, Types } from 'mongoose';
import type { ClassDocument } from '../classes/schemas/class.schema';
import type { UserDocument } from '../users/schemas/user.schema';
import { NOT_ARCHIVED } from '../common/archive/archive';
import { UserRole } from '../common/enums/role.enum';
import { toIdString } from '../common/authz';

/** Một người nhận thông báo, kèm học sinh mà thông báo nói tới. */
export interface StudentParentRecipient {
  userId: string;
  studentId: string;
}

/** childEmail cũ chưa chuẩn hoá (chữ hoa, khoảng trắng, ký tự lạ): lấy về rồi so ở code. */
const NOT_NORMALIZED = /[^a-z0-9@._+-]/;

const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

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
      ...NOT_ARCHIVED,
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
      ...NOT_ARCHIVED,
      $or: [
        { childrenIds: { $in: studentIds } },
        { childEmail: { $in: [...emailOf.values()] } },
        { childEmail: NOT_NORMALIZED },
      ],
    })
    .select('childrenIds childEmail')
    .lean()
    .exec();

  // Tra theo id và email thay vì so từng cặp (cron gọi với hàng nghìn học sinh).
  const byChildId = new Map<string, number[]>();
  const byEmail = new Map<string, number[]>();
  parents.forEach((p, index) => {
    for (const id of p.childrenIds ?? []) push(byChildId, id, index);
    const email = p.childEmail?.toLowerCase().trim();
    if (email) push(byEmail, email, index);
  });

  const out: StudentParentRecipient[] = [];
  for (const s of students) {
    const studentId = s._id.toString();
    const email = emailOf.get(studentId);
    out.push({ userId: studentId, studentId });
    const own = new Set([
      ...(byChildId.get(studentId) ?? []),
      ...((email && byEmail.get(email)) || []),
    ]);
    for (const index of [...own].sort((x, y) => x - y)) {
      out.push({ userId: parents[index]._id.toString(), studentId });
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
  const cls = await classModel
    .findById(classId)
    .select('studentIds')
    .lean()
    .exec();
  const studentIds = (cls?.studentIds ?? [])
    .map((id) => toIdString(id))
    .filter((id): id is string => !!id && Types.ObjectId.isValid(id));
  return findStudentParentRecipients(userModel, [...new Set(studentIds)]);
}
