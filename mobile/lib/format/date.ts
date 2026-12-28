/**
 * Dates and times shown to users, always in Vietnam time (UTC+7, no DST),
 * whatever the phone's time zone. A missing or invalid value shows "—"
 * (never "Invalid Date", never 01/01/1970).
 *
 * Pure module (no Intl, no React Native) so it can be unit-tested in Node.
 */

export const DASH = "—";
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const WEEKDAYS = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

/** Date from an ISO string, a Date, a timestamp or { $date }; null when missing or invalid. */
export function toDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const raw = typeof value === "object" && value !== null && "$date" in (value as any) ? (value as any).$date : value;
  if (raw === null || raw === undefined || raw === "") return null;
  const d = raw instanceof Date ? raw : new Date(raw as any);
  return Number.isNaN(d.getTime()) ? null : d;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Calendar parts of `d` in Vietnam time. */
function vn(d: Date) {
  const s = new Date(d.getTime() + VN_OFFSET_MS);
  return {
    year: s.getUTCFullYear(),
    month: s.getUTCMonth() + 1,
    day: s.getUTCDate(),
    hour: s.getUTCHours(),
    minute: s.getUTCMinutes(),
    weekday: s.getUTCDay(),
  };
}

/** "24/12/2026" */
export function formatDateVN(value: unknown): string {
  const d = toDate(value);
  if (!d) return DASH;
  const p = vn(d);
  return `${pad(p.day)}/${pad(p.month)}/${p.year}`;
}

/** "17:30" */
export function formatTimeVN(value: unknown): string {
  const d = toDate(value);
  if (!d) return DASH;
  const p = vn(d);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** "24/12/2026 17:30" */
export function formatDateTimeVN(value: unknown): string {
  const d = toDate(value);
  return d ? `${formatDateVN(d)} ${formatTimeVN(d)}` : DASH;
}

/** "Thứ Năm, 24/12/2026" */
export function formatWeekdayDateVN(value: unknown): string {
  const d = toDate(value);
  return d ? `${WEEKDAYS[vn(d).weekday]}, ${formatDateVN(d)}` : DASH;
}

/** "10:12 hôm nay", "16:25 hôm qua", "23/12/2026" (Vietnam time). */
export function dayText(value: unknown, now: Date = new Date()): string {
  const day = formatDateVN(value);
  if (day === DASH) return DASH;
  if (day === formatDateVN(now)) return `${formatTimeVN(value)} hôm nay`;
  const yesterday = formatDateVN(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  return day === yesterday ? `${formatTimeVN(value)} hôm qua` : day;
}

/** "17:30 – 19:00"; one end missing → that end shows "—"; both missing → "—". */
export function formatTimeRangeVN(start: unknown, end: unknown): string {
  const a = toDate(start);
  const b = toDate(end);
  if (!a && !b) return DASH;
  return `${a ? formatTimeVN(a) : DASH} – ${b ? formatTimeVN(b) : DASH}`;
}
