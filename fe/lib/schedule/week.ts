/** Tính tuần (thứ Hai đến Chủ nhật) cho lịch của học sinh, phụ huynh và giáo viên. */

/** Nhãn ngắn, bắt đầu từ thứ Hai. */
export const WEEKDAY_LABELS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

const pad = (n: number) => String(n).padStart(2, "0");

/** 0 giờ thứ Hai của tuần chứa `date` (giờ máy). */
export function getStartOfWeek(date: Date): Date {
  const day = date.getDay();
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - day + (day === 0 ? -6 : 1),
  );
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/** "26/12" */
export function formatDayMonth(date: Date): string {
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
}

/** "21 - 27/12/2026", hoặc "28/12 - 03/01/2027" khi tuần vắt qua hai tháng. */
export function formatWeekRange(startOfWeek: Date): string {
  const end = addDays(startOfWeek, 6);
  const endText = `${formatDayMonth(end)}/${end.getFullYear()}`;
  return startOfWeek.getMonth() === end.getMonth()
    ? `${pad(startOfWeek.getDate())} - ${endText}`
    : `${formatDayMonth(startOfWeek)} - ${endText}`;
}

export function isSameWeek(a: Date, b: Date): boolean {
  return getStartOfWeek(a).getTime() === getStartOfWeek(b).getTime();
}

export interface WeekOption {
  value: string;
  label: string;
  startDate: Date;
}

/**
 * Các tuần có ngày nằm trong năm `year`, từ tuần chứa `from` tới tuần chứa `to`.
 * Tuần vắt qua Tết dương lịch có trong danh sách của cả hai năm.
 */
export function getWeeksInYear(year: number, from: Date, to: Date): WeekOption[] {
  const first = getStartOfWeek(from).getTime();
  const last = getStartOfWeek(to).getTime();
  const weeks: WeekOption[] = [];
  for (
    let start = getStartOfWeek(new Date(year, 0, 1));
    start.getFullYear() <= year && start.getTime() <= last;
    start = addDays(start, 7)
  ) {
    if (start.getTime() < first) continue;
    weeks.push({
      value: start.toISOString(),
      label: `${formatDayMonth(start)} - ${formatDayMonth(addDays(start, 6))}`,
      startDate: start,
    });
  }
  return weeks;
}

/** Các năm chọn được, mới nhất trước. */
export function getAvailableYears(from: Date, to: Date): number[] {
  const years: number[] = [];
  const endYear = addDays(getStartOfWeek(to), 6).getFullYear();
  for (let year = endYear; year >= from.getFullYear(); year--) years.push(year);
  return years;
}

/** Tuần mở ra khi đổi năm: tuần này nếu thuộc năm đó, không thì tuần gần hôm nay nhất. */
export function defaultWeekOfYear(weeks: WeekOption[], now: Date): Date | undefined {
  if (weeks.length === 0) return undefined;
  const current = weeks.find((w) => isSameWeek(w.startDate, now));
  if (current) return current.startDate;
  return weeks[0].startDate > now
    ? weeks[0].startDate
    : weeks[weeks.length - 1].startDate;
}
