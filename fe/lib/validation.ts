/**
 * Kiểm tra dữ liệu nhập dùng chung cho các form. Trả câu lỗi tiếng Việt, hoặc null nếu hợp lệ.
 */
import { toLocalDateString } from "@/lib/date";

/** Bỏ khoảng trắng, dấu chấm, gạch nối, ngoặc trong số điện thoại. */
export function normalizePhone(input: string): string {
  return input.replace(/[\s.\-()]/g, "");
}

/**
 * Số di động Việt Nam: 10 số bắt đầu bằng 03, 05, 07, 08, 09,
 * hoặc dạng +84 / 84 theo sau 9 số (bỏ số 0 đầu).
 */
export function isValidVnPhone(input: string): boolean {
  const p = normalizePhone(input);
  return /^(0|\+?84)(3|5|7|8|9)\d{8}$/.test(p);
}

/** Lỗi SĐT; trường không bắt buộc thì để trống là hợp lệ. */
export function phoneError(input: string | undefined, required = false): string | null {
  const value = (input ?? "").trim();
  if (!value) return required ? "Vui lòng nhập số điện thoại" : null;
  return isValidVnPhone(value)
    ? null
    : "Số điện thoại không hợp lệ (vd 0912345678 hoặc +84912345678)";
}

/** Số tiền phải là số nguyên dương (đồng). */
export function amountError(input: string | number | "" | undefined | null): string | null {
  if (input === "" || input === undefined || input === null) {
    return "Vui lòng nhập số tiền";
  }
  const n = typeof input === "number" ? input : Number(String(input).replace(/[.,\s]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return "Số tiền phải lớn hơn 0";
  if (!Number.isInteger(n)) return "Số tiền phải là số nguyên (đồng)";
  return null;
}

/** Hạn đóng / hạn nộp ("YYYY-MM-DD") không được ở quá khứ; hôm nay vẫn được. */
export function futureDateError(dateKey: string | undefined, label = "Hạn"): string | null {
  if (!dateKey) return null;
  return dateKey < toLocalDateString() ? `${label} không được ở trong quá khứ` : null;
}

/**
 * Đọc điểm người dùng gõ, nhận cả dấu phẩy thập phân ("8,5" = 8.5).
 * Trả null nếu để trống, NaN nếu không phải số.
 */
export function parseScore(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") return input;
  const s = input.trim();
  if (!s) return null;
  if (!/^\d+([.,]\d+)?$/.test(s)) return Number.NaN;
  return Number(s.replace(",", "."));
}

/** Lỗi điểm: phải là số trong [0, maxScore]. */
export function scoreError(score: number | null, maxScore: number): string | null {
  if (score === null) return null;
  if (Number.isNaN(score)) return "Điểm không hợp lệ";
  if (score < 0) return "Điểm không được âm";
  if (score > maxScore) return `Điểm không được lớn hơn ${maxScore}`;
  return null;
}
