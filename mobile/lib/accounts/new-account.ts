import { isValidEmail } from "@/lib/auth/login-input";
import { isBranchOpen, type BranchFlags } from "@/lib/branches/status";

/**
 * Checks of the "Tạo tài khoản mới" form before POST /users.
 * - Branch is required for student, parent and teacher.
 * - Parent: "Email học sinh (con)" is optional; when given it must be an email.
 */

export const MSG_NAME_REQUIRED = "Vui lòng nhập họ tên";
export const MSG_EMAIL_REQUIRED = "Vui lòng nhập email";
export const MSG_EMAIL_INVALID = "Email không hợp lệ, ví dụ ten@gmail.com";
export const MSG_BRANCH_REQUIRED = "Vui lòng chọn cơ sở";
export const MSG_CHILD_EMAIL_INVALID = "Email học sinh (con) không hợp lệ";
export const MSG_CHILD_EMAIL_SELF = "Email học sinh (con) phải khác email phụ huynh";
export const CHILD_EMAIL_NOTE = "Dùng để liên kết phụ huynh với học sinh";

const BRANCH_ROLES = new Set(["student", "parent", "teacher"]);

export const needsBranch = (role: string) => BRANCH_ROLES.has(role);

export function newAccountError(form: {
  fullName: string;
  email: string;
  role: string;
  branchId?: string;
  childEmail?: string;
}): string | null {
  if (!form.fullName.trim()) return MSG_NAME_REQUIRED;
  const email = form.email.trim().toLowerCase();
  if (!email) return MSG_EMAIL_REQUIRED;
  if (!isValidEmail(email)) return MSG_EMAIL_INVALID;
  if (needsBranch(form.role) && !(form.branchId ?? "").trim()) return MSG_BRANCH_REQUIRED;
  if (form.role === "parent") {
    const child = (form.childEmail ?? "").trim().toLowerCase();
    if (child && !isValidEmail(child)) return MSG_CHILD_EMAIL_INVALID;
    if (child && child === email) return MSG_CHILD_EMAIL_SELF;
  }
  return null;
}

/**
 * Branch preselected when the form opens: the branch chosen in the app if it
 * is still in the list and open, otherwise the only open branch, otherwise none.
 */
export function defaultBranchId(
  branches: ({ _id: string } & BranchFlags)[],
  selectedId: string | null | undefined,
): string {
  const open = branches.filter(isBranchOpen);
  if (selectedId && open.some((b) => b._id === selectedId)) return selectedId;
  return open.length === 1 ? open[0]._id : "";
}
