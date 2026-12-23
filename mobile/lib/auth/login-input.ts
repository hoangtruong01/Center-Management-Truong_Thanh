// Login form input (POST /auth/login, LoginDto: @IsEmail email, @MinLength(6) password).
//
// - Email: trimmed and lower-cased (the server stores emails lower-case and
//   looks them up as sent). A malformed email is caught here, not sent.
// - Password: NEVER trimmed. Change-password keeps spaces as typed, so a
//   password ending with a space must be sent exactly the same at login.

export const MSG_EMAIL_REQUIRED = "Vui lòng nhập email";
export const MSG_EMAIL_INVALID = "Email không hợp lệ, ví dụ ten@gmail.com";
export const MSG_PASSWORD_REQUIRED = "Vui lòng nhập mật khẩu";
export const MSG_BAD_CREDENTIALS = "Email hoặc mật khẩu không đúng";
export const MSG_ACCOUNT_DISABLED = "Tài khoản đang bị khoá hoặc chờ duyệt. Vui lòng liên hệ trung tâm.";

export const normalizeEmail = (email: string | null | undefined) =>
  String(email ?? "").trim().toLowerCase();

// Same shape class-validator's @IsEmail accepts for ordinary addresses.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const isValidEmail = (email: string) => EMAIL_RE.test(email);

export type LoginInput =
  | { ok: true; email: string; password: string }
  | { ok: false; message: string };

export function loginInput(email: string, password: string): LoginInput {
  const e = normalizeEmail(email);
  if (!e) return { ok: false, message: MSG_EMAIL_REQUIRED };
  if (!isValidEmail(e)) return { ok: false, message: MSG_EMAIL_INVALID };
  const p = typeof password === "string" ? password : "";
  if (p.length === 0) return { ok: false, message: MSG_PASSWORD_REQUIRED };
  return { ok: true, email: e, password: p };
}

/**
 * Message for a failed POST /auth/login, or null to let the caller use its
 * general translation (network, 5xx, rate limit…).
 * 400 = input refused by LoginDto (e.g. password shorter than 6): same answer
 * as wrong credentials, so it does not reveal anything more.
 */
export function loginErrorMessage(error: any): string | null {
  const status = error?.response?.status;
  if (status === 400) return MSG_BAD_CREDENTIALS;
  if (status === 401) {
    const raw = error?.response?.data?.message;
    const text = (Array.isArray(raw) ? raw.join(" ") : String(raw ?? "")).toLowerCase();
    if (text.includes("not active")) return MSG_ACCOUNT_DISABLED;
    return MSG_BAD_CREDENTIALS;
  }
  return null;
}
