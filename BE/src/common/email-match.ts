/**
 * So khớp email (childEmail, email học sinh) không phân biệt hoa thường, bỏ khoảng trắng thừa.
 * Dữ liệu cũ có thể lưu childEmail khác hoa thường / thừa khoảng trắng, nên chỗ ĐỌC
 * dùng emailMatcher; chỗ GHI dùng normalizeEmail.
 */
export function normalizeEmail(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Regex khớp đúng email (không phân biệt hoa thường, cho phép khoảng trắng 2 đầu). */
export function emailMatcher(email: string): RegExp {
  return new RegExp(`^\\s*${escapeRegex(email.trim())}\\s*$`, 'i');
}
