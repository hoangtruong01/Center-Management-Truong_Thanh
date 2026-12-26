// ACC-05.MOB: "Quên mật khẩu" on the login screen.
//
// - POST /auth/forgot-password (ForgotPasswordDto: @IsEmail email). The
//   server answers the same way whether the email exists or not; the app
//   always shows FORGOT_DONE so nothing tells whether an account exists.
// - POST /auth/contact-admin (ContactAdminDto: name, email?, phone?, message,
//   type register|support|other; at least a phone or an email). Shows up for the admin on the web.
// - 429 (too many requests) → MSG_TRY_LATER.
//
// Pure module (no React Native import) so it can be unit-tested in Node.

import { friendlyError } from "../errors";
import { isValidEmail, normalizeEmail, MSG_EMAIL_INVALID, MSG_EMAIL_REQUIRED } from "./login-input";

export const FORGOT_DONE =
  "Nếu thông tin đúng, trung tâm sẽ liên hệ để cấp lại mật khẩu";
export const CONTACT_DONE =
  "Đã gửi yêu cầu. Trung tâm sẽ liên hệ với bạn qua email hoặc số điện thoại.";
export const MSG_TRY_LATER = "Vui lòng thử lại sau ít phút";
export const MSG_CONTACT_REQUIRED = "Vui lòng nhập họ tên và nội dung";
export const MSG_CONTACT_WAY = "Vui lòng nhập số điện thoại hoặc email";
export const MSG_PHONE_INVALID = "Số điện thoại không hợp lệ, ví dụ 0901 234 567";
const PHONE_MIN_DIGITS = 8;

// Same limits as ContactAdminDto (BE/src/auth/dto/forgot-password.dto.ts).
export const CONTACT_NAME_MAX = 100;
export const CONTACT_PHONE_MAX = 20;
export const CONTACT_MESSAGE_MAX = 1000;
export const CONTACT_TYPES = [
  { value: "support", label: "Hỗ trợ / cấp lại mật khẩu" },
  { value: "register", label: "Đăng ký tài khoản mới" },
  { value: "other", label: "Khác" },
] as const;
export type ContactType = (typeof CONTACT_TYPES)[number]["value"];

export type Checked<T> = { ok: true; body: T } | { ok: false; message: string };

export function forgotInput(email: string): Checked<{ email: string }> {
  const e = normalizeEmail(email);
  if (!e) return { ok: false, message: MSG_EMAIL_REQUIRED };
  if (!isValidEmail(e)) return { ok: false, message: MSG_EMAIL_INVALID };
  return { ok: true, body: { email: e } };
}

export interface ContactBody {
  name: string;
  email?: string;
  phone?: string;
  message: string;
  type: ContactType;
}

export function contactInput(form: {
  name: string;
  email: string;
  phone: string;
  message: string;
  type: ContactType;
}): Checked<ContactBody> {
  const name = form.name.trim();
  const email = normalizeEmail(form.email);
  const phone = form.phone.trim();
  const message = form.message.trim();
  if (!name || !message) return { ok: false, message: MSG_CONTACT_REQUIRED };
  if (!phone && !email) return { ok: false, message: MSG_CONTACT_WAY };
  // The phone is the only way to answer: it must look like a number.
  if (!email && phone.replace(/\D/g, "").length < PHONE_MIN_DIGITS) {
    return { ok: false, message: MSG_PHONE_INVALID };
  }
  if (email && !isValidEmail(email)) return { ok: false, message: MSG_EMAIL_INVALID };
  const body: ContactBody = {
    name: name.slice(0, CONTACT_NAME_MAX),
    message: message.slice(0, CONTACT_MESSAGE_MAX),
    type: form.type,
  };
  if (email) body.email = email;
  if (phone) body.phone = phone.slice(0, CONTACT_PHONE_MAX);
  return { ok: true, body };
}

/** Error text for both requests: 429 → MSG_TRY_LATER, otherwise the usual mapping. */
export function requestError(error: any, fallback: string): string {
  if (error?.response?.status === 429) return MSG_TRY_LATER;
  return friendlyError(error, fallback);
}

export interface Hotline {
  label: string;
  url: string;
}

/**
 * Center hotlines from EXPO_PUBLIC_CENTER_HOTLINE (set per EAS environment),
 * separated by commas: one call button each. Empty → [] (no button).
 */
export function hotlines(raw: string | undefined | null): Hotline[] {
  const found = new Map<string, Hotline>();
  for (const part of String(raw ?? "").split(",")) {
    const label = part.trim();
    const digits = label.replace(/[^\d+]/g, "");
    if (digits.replace(/\D/g, "").length < 3) continue;
    const url = `tel:${digits}`;
    if (!found.has(url)) found.set(url, { label, url });
  }
  return [...found.values()];
}
