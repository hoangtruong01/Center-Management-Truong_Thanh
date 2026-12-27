import type { User } from "@/lib/stores/auth-store";

/** Người đang đăng nhập, theo dạng các trang vai trò cần. */
export const toDashboardUser = (user: User) => ({
  id: user._id || user.id || "",
  name: user.name,
  email: user.email,
  role: user.role || "student",
  phone: user.phone,
  avatarUrl: user.avatarUrl,
  studentCode: user.studentCode || "",
  teacherCode: user.teacherCode || "",
  parentCode: user.parentCode || "",
  gender: user.gender || "other",
  dateOfBirth: user.dateOfBirth,
  parentName: user.parentName,
  parentPhone: user.parentPhone,
  childEmail: user.childEmail,
});

export type DashboardUser = ReturnType<typeof toDashboardUser>;
