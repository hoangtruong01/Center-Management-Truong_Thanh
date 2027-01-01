/**
 * Ngày theo lịch của máy người dùng (ở Việt Nam là giờ UTC+7).
 *
 * Không dùng `date.toISOString().split("T")[0]`: toISOString là giờ UTC, nên ở Việt Nam
 * mọi thời điểm từ 00:00 đến 06:59 sáng bị tính sang NGÀY HÔM TRƯỚC. Giống mobile/lib/date.ts.
 */

const pad = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" theo ngày của máy cho `date` (mặc định hôm nay). */
export function toLocalDateString(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Năm hiện tại theo giờ Việt Nam, kể cả khi máy đặt múi giờ khác. */
export function currentYear(): number {
  return new Date(Date.now() + 7 * 3_600_000).getUTCFullYear();
}

/** Năm đầu trung tâm có số liệu trên hệ thống. */
const FIRST_YEAR = 2024;

/** Các năm cho ô chọn năm của báo cáo, mới nhất trước: [2027, 2026, 2025, 2024]. */
export function reportYears(): number[] {
  return Array.from({ length: currentYear() - FIRST_YEAR + 1 }, (_, i) => currentYear() - i);
}

/** "YYYY-MM-DD" của một ngày có thật; dùng cho giá trị lấy từ đường dẫn. */
export function isDateKey(value: string): value is string {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Như toLocalDateString nhưng nhận chuỗi/Date tuỳ ý; trả "" nếu không hợp lệ. */
export function toLocalDateInput(value: string | Date | undefined | null): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "" : toLocalDateString(date);
}

/** "YYYY-MM-DDTHH:mm" theo giờ máy, cho ô <input type="datetime-local">; "" nếu không hợp lệ. */
export function toLocalDateTimeInput(value: string | Date | undefined | null): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${toLocalDateString(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const VN_DATE = { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" } as const;

/** "04/01/2027" theo giờ Việt Nam, luôn đủ hai chữ số. */
export const formatDate = (value: string | number | Date) => new Date(value).toLocaleDateString("vi-VN", VN_DATE);

/** "08:05 04/01/2027" theo giờ Việt Nam. */
export const formatDateTime = (value: string | number | Date) =>
  new Date(value).toLocaleString("vi-VN", { ...VN_DATE, hour: "2-digit", minute: "2-digit" });
