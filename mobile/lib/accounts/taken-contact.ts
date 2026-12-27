import { errorCode, friendlyError } from "@/lib/errors";

/**
 * POST /users refused because the email or the phone already belongs to
 * another account: 409 { code: "USER_EXISTS", fields: ["email", "phone"] }
 * (`fields` holds only the ones taken, one or both).
 * An older server sends 409 "User already exists" without `fields`: the app
 * cannot tell which one, so it says so in one sentence instead.
 */

export interface TakenContactErrors {
  email?: string;
  phone?: string;
}

export const MSG_EMAIL_TAKEN = "Email này đã được sử dụng. Vui lòng dùng email khác.";
export const MSG_PHONE_TAKEN = "Số điện thoại này đã được sử dụng. Vui lòng dùng số khác.";
export const MSG_CONTACT_TAKEN = "Email hoặc số điện thoại này đã được sử dụng.";
export const MSG_CREATE_FAILED = "Không thể tạo tài khoản";

const USER_EXISTS = "USER_EXISTS";

interface HttpError {
  response?: { status?: number; data?: { message?: unknown; fields?: unknown } };
}

/** One message per taken field, or null when the error does not name a field. */
export function takenContactErrors(error: unknown): TakenContactErrors | null {
  if (errorCode(error) !== USER_EXISTS) return null;
  const fields = (error as HttpError).response?.data?.fields;
  if (!Array.isArray(fields)) return null;
  const errors: TakenContactErrors = {};
  if (fields.includes("email")) errors.email = MSG_EMAIL_TAKEN;
  if (fields.includes("phone")) errors.phone = MSG_PHONE_TAKEN;
  return errors.email || errors.phone ? errors : null;
}

export function createErrorMessage(error: unknown): string {
  const res = (error as HttpError | undefined)?.response;
  const isTaken =
    errorCode(error) === USER_EXISTS ||
    (res?.status === 409 && /user already exists/i.test(String(res.data?.message ?? "")));
  return isTaken ? MSG_CONTACT_TAKEN : friendlyError(error, MSG_CREATE_FAILED);
}
