import { randomInt } from 'crypto';

/**
 * SEC-03 (3.1): mật khẩu tạm cho tài khoản do admin tạo, đặt lại, hoặc import.
 * Thay cho mật khẩu mặc định dùng chung (ai biết mật khẩu chung + email là chiếm được
 * tài khoản trước khi chủ thật đăng nhập).
 *
 * - 12 ký tự, sinh bằng crypto.randomInt (không lệch phân phối).
 * - Bỏ ký tự dễ nhầm khi đọc/gõ lại: 0 O o, 1 l I.
 * - Luôn có chữ hoa, chữ thường và chữ số.
 * Chỉ trả 1 lần trong phản hồi API; không ghi log, không lưu dạng rõ.
 */
export const TEMP_PASSWORD_LENGTH = 12;

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const DIGITS = '23456789';
export const TEMP_PASSWORD_ALPHABET = UPPER + LOWER + DIGITS;

export function generateTempPassword(length = TEMP_PASSWORD_LENGTH): string {
  for (;;) {
    let out = '';
    for (let i = 0; i < length; i++) {
      out += TEMP_PASSWORD_ALPHABET[randomInt(TEMP_PASSWORD_ALPHABET.length)];
    }
    if (
      [...out].some((c) => UPPER.includes(c)) &&
      [...out].some((c) => LOWER.includes(c)) &&
      [...out].some((c) => DIGITS.includes(c))
    ) {
      return out;
    }
  }
}
