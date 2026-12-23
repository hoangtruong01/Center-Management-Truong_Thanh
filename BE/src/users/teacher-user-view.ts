import { UserRole } from '../common/enums/role.enum';

/**
 * SEC-04 (d): giáo viên chỉ được thấy thông tin tối thiểu của người khác trong chi nhánh.
 * Không có SĐT, ngày sinh, SĐT phụ huynh, học bổng, email của HS/GV.
 * Phụ huynh có thêm childEmail vì teacher-dashboard dùng nó để tìm phụ huynh của học sinh
 * khi gửi thông báo điểm danh.
 */
export interface TeacherUserView {
  _id: string;
  name: string;
  role: UserRole;
  branchId?: string;
  studentCode?: string;
  parentCode?: string;
  childEmail?: string;
}

type UserLike = {
  _id?: unknown;
  name?: string;
  role?: UserRole;
  branchId?: unknown;
  studentCode?: string;
  parentCode?: string;
  childEmail?: string;
  toObject?: () => unknown;
};

export function toTeacherUserView(user: UserLike): TeacherUserView {
  const u = (
    typeof user.toObject === 'function' ? user.toObject() : user
  ) as UserLike;
  const view: TeacherUserView = {
    _id: String(u._id),
    name: u.name ?? '',
    role: u.role as UserRole,
  };
  if (u.branchId) view.branchId = String(u.branchId);
  if (u.role === UserRole.Student && u.studentCode) {
    view.studentCode = u.studentCode;
  }
  if (u.role === UserRole.Parent) {
    if (u.parentCode) view.parentCode = u.parentCode;
    if (u.childEmail) view.childEmail = u.childEmail;
  }
  return view;
}
