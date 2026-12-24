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
 * 403 AUTH_ROLE_MISMATCH / AUTH_BRANCH_MISMATCH = sai mục / sai cơ sở (mật khẩu đúng).
 * 400 = input refused by LoginDto (e.g. password shorter than 6): same answer
 * as wrong credentials, so it does not reveal anything more.
 */
export function loginErrorMessage(error: any): string | null {
  const status = error?.response?.status;
  if (status === 403) {
    const code = error?.response?.data?.code;
    if (code === AUTH_ROLE_MISMATCH) return MSG_ROLE_MISMATCH;
    if (code === AUTH_BRANCH_MISMATCH) return MSG_BRANCH_MISMATCH;
    return null;
  }
  if (status === 400) return MSG_BAD_CREDENTIALS;
  if (status === 401) {
    const raw = error?.response?.data?.message;
    const text = (Array.isArray(raw) ? raw.join(" ") : String(raw ?? "")).toLowerCase();
    if (text.includes("not active")) return MSG_ACCOUNT_DISABLED;
    return MSG_BAD_CREDENTIALS;
  }
  return null;
}

// ---- Vai trò / cơ sở gửi kèm đăng nhập (SEC-03 3.4) ----
// BE mới kiểm vai trò và cơ sở SAU khi mật khẩu đúng, trả 403 kèm code.
// BE cũ (forbidNonWhitelisted) trả 400 "property role should not exist"
// → gọi lại MỘT lần chỉ với email + mật khẩu; màn đăng nhập vẫn tự so vai trò
// sau đó, nên đăng nhập kiểu cũ vẫn an toàn (lúc deploy BE xong sau app).

export const AUTH_ROLE_MISMATCH = "AUTH_ROLE_MISMATCH";
export const AUTH_BRANCH_MISMATCH = "AUTH_BRANCH_MISMATCH";
export const MSG_ROLE_MISMATCH = "Tài khoản không đăng nhập được ở mục này";
export const MSG_BRANCH_MISMATCH = "Tài khoản không đăng nhập được ở cơ sở này";

export type LoginScope = { role?: string | null; branchId?: string | null };
export type LoginBody = { email: string; password: string; role?: string; branchId?: string };

export function buildLoginBody(email: string, password: string, scope?: LoginScope): LoginBody {
  const body: LoginBody = { email, password };
  if (scope?.role) body.role = scope.role;
  if (scope?.branchId) body.branchId = scope.branchId;
  return body;
}

/** 400 của BE cũ vì không biết trường role / branchId. */
export function isLegacyScopeRejection(error: any): boolean {
  if (error?.response?.status !== 400) return false;
  const raw = error?.response?.data?.message;
  const text = Array.isArray(raw) ? raw.join(" ") : String(raw ?? "");
  return /property (role|branchId) should not exist/i.test(text);
}

/**
 * POST /auth/login kèm vai trò/cơ sở; nếu BE cũ từ chối hai trường này thì
 * gọi lại đúng 1 lần với { email, password }.
 */
export async function postLogin<T>(
  post: (body: LoginBody) => Promise<T>,
  email: string,
  password: string,
  scope?: LoginScope,
): Promise<T> {
  const body = buildLoginBody(email, password, scope);
  try {
    return await post(body);
  } catch (error) {
    const hadScope = body.role !== undefined || body.branchId !== undefined;
    if (hadScope && isLegacyScopeRejection(error)) return post({ email, password });
    throw error;
  }
}
