import { friendlyError } from "@/lib/errors";

/**
 * PATCH /users/me/profile (UpdateMyProfileDto: name, phone, avatarUrl only).
 * - phone "" clears the number on the server (unset). It used to be left out,
 *   so an emptied number was kept on the server while the app showed none.
 * - Same rules as the DTO are checked first so most mistakes never reach it;
 *   server messages (Vietnamese, possibly several) are shown as they are.
 */

export const MSG_NAME_EMPTY = "Họ tên không được để trống";
export const MSG_NAME_LONG = "Họ tên tối đa 100 ký tự";
export const MSG_PHONE_LONG = "Số điện thoại tối đa 20 ký tự";
export const MSG_PHONE_FORMAT =
  "Số điện thoại chỉ gồm chữ số, dấu cách, dấu chấm, gạch ngang, có thể bắt đầu bằng +";
export const MSG_PHONE_TAKEN = "Số điện thoại này đã được sử dụng";
export const MSG_PROFILE_FAILED = "Không thể cập nhật thông tin";
export const MSG_AVATAR_FAILED = "Không thể cập nhật ảnh đại diện. Vui lòng thử lại.";

// Same pattern as UpdateMyProfileDto.phone ("" allowed = clear).
const PHONE_RE = /^(\+?\d[\d .-]{5,18})?$/;

export function profileFormError(form: { fullName: string; phone: string }): string | null {
  const name = (form.fullName ?? "").trim();
  if (!name) return MSG_NAME_EMPTY;
  if (name.length > 100) return MSG_NAME_LONG;
  const phone = (form.phone ?? "").trim();
  if (phone.length > 20) return MSG_PHONE_LONG;
  if (!PHONE_RE.test(phone)) return MSG_PHONE_FORMAT;
  return null;
}

/** Body: name + phone ("" when emptied, so the server clears it). Never other keys. */
export function profileBody(form: { fullName: string; phone: string }): { name: string; phone: string } {
  return { name: (form.fullName ?? "").trim(), phone: (form.phone ?? "").trim() };
}

/** Phone kept in the app after saving: none when cleared. */
export const savedPhone = (phone: string): string | undefined => {
  const p = (phone ?? "").trim();
  return p ? p : undefined;
};

export function profileErrorMessage(error: any): string {
  const message = friendlyError(error, MSG_PROFILE_FAILED);
  if (error?.response?.status === 409 && message === MSG_PROFILE_FAILED) return MSG_PHONE_TAKEN;
  return message;
}

export const avatarErrorMessage = (error: any) => friendlyError(error, MSG_AVATAR_FAILED);
