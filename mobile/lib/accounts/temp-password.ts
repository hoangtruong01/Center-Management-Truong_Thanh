import api from "@/lib/api";
import { errorCode, friendlyError } from "@/lib/errors";
import { statusOf } from "./status";

/**
 * Temporary passwords set by an admin (approved draft, BE b1a8ace / SEC-03 3.1).
 *
 * - POST /users without `password`: the server makes a random temporary
 *   password and returns it once as `tempPassword`. The app never sends a
 *   password (not even "").
 * - POST /users/:id/reset-password (admin): { userId, tempPassword, mustChangePassword: true }.
 *   Another admin gave one less than 10 minutes ago: 409 PASSWORD_JUST_RESET, says who
 *   and when; { force: true } gives a new one all the same.
 * - The user must change it at the next sign-in.
 *
 * The password lives only in the screen's state while its box is open: never
 * in a store, a log or an error report. It is shown exactly as received.
 */

export const MSG_ONCE =
  "Mật khẩu chỉ hiện một lần. Hãy giao cho người dùng; họ sẽ phải đổi ở lần đăng nhập đầu.";
export const MSG_NO_TEMP =
  "Đã tạo tài khoản. Máy chủ không trả mật khẩu tạm; hãy dùng 'Cấp lại mật khẩu'.";
export const MSG_CREATE_NOTE =
  "Hệ thống sẽ tạo mật khẩu tạm. Người dùng phải đổi mật khẩu ở lần đăng nhập đầu.";
export const MSG_CLOSE_CONFIRM = "Bạn sẽ không xem lại được mật khẩu tạm.";
export const MSG_USER_GONE = "Tài khoản không còn tồn tại.";
export const MSG_DISABLED_NOTE =
  "Tài khoản đang bị khoá hoặc chờ duyệt, cấp lại chưa đăng nhập được.";

export type AccountRole = "student" | "parent" | "teacher" | "admin";

export interface NewAccountForm {
  fullName: string;
  email: string;
  phone: string;
  role: AccountRole;
  /** Branch of the account (CreateUserDto.branchId). */
  branchId?: string;
  /** Parent only: the child's email, links the parent to the student (CreateUserDto.childEmail). */
  childEmail?: string;
}

/** Body of POST /users: no password key, so the server makes one. */
export function createPayload(form: NewAccountForm): Record<string, string> {
  const body: Record<string, string> = {
    name: form.fullName.trim(),
    email: form.email.trim().toLowerCase(),
    role: form.role,
  };
  const phone = form.phone.trim();
  if (phone) body.phone = phone;
  const branchId = (form.branchId ?? "").trim();
  if (branchId) body.branchId = branchId;
  // The server matches childEmail against the student's (lower-case) email as stored.
  const childEmail = (form.childEmail ?? "").trim().toLowerCase();
  if (form.role === "parent" && childEmail) body.childEmail = childEmail;
  return body;
}

/** The temporary password exactly as sent (no trimming, no grouping), or null. */
export function tempPasswordOf(data: any): string | null {
  const p = data?.tempPassword;
  return typeof p === "string" && p.length > 0 ? p : null;
}

export interface CreatedAccount {
  name: string;
  email: string;
  tempPassword: string | null;
}

export function readCreated(data: any, form: NewAccountForm): CreatedAccount {
  return {
    name: (typeof data?.name === "string" && data.name) || form.fullName.trim(),
    email: (typeof data?.email === "string" && data.email) || form.email.trim().toLowerCase(),
    tempPassword: tempPasswordOf(data),
  };
}

/** No reset button on the signed-in admin's own account. */
export const canReset = (targetId: string | undefined, currentUserId: string | undefined) =>
  !!targetId && !!currentUserId && String(targetId) !== String(currentUserId);

/** Locked or pending: a new temporary password still cannot sign in. */
export const isDisabledAccount = (u: { status?: unknown } | null | undefined) =>
  !!u && statusOf(u) !== "active";

export const resetConfirmText = (name: string) =>
  `Cấp mật khẩu tạm mới cho ${name}? Mật khẩu hiện tại sẽ hết dùng được.`;

/** Another admin has just given a password: ask before replacing it. */
export const isJustReset = (error: unknown) => errorCode(error) === "PASSWORD_JUST_RESET";
export const RESET_AGAIN = "Vẫn cấp lại";

export function resetErrorMessage(error: any): string {
  if (error?.response?.status === 404) return MSG_USER_GONE;
  return friendlyError(error, "Chưa cấp lại được mật khẩu. Vui lòng thử lại.");
}

// ---------- API ----------

export async function createAccount(form: NewAccountForm): Promise<CreatedAccount> {
  const res = await api.post("/users", createPayload(form));
  return readCreated(res.data, form);
}

export async function resetPassword(userId: string, force = false): Promise<string | null> {
  const res = await api.post(`/users/${userId}/reset-password`, force ? { force } : undefined);
  return tempPasswordOf(res.data);
}
