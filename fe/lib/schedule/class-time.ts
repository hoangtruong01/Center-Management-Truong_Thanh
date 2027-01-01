import { normalizeHHMM } from "@/lib/schedule/cancelled-slots";
import { addDays } from "@/lib/schedule/week";

const MARGIN_MS = 15 * 60_000;

/** Dùng khi server chưa trả mốc (GET /attendance/rules). */
export const DEFAULT_EDIT_DAYS = 7;

/**
 * Giáo viên điểm danh được buổi này chưa (ATT-02):
 * - early: còn hơn 15 phút mới tới giờ học.
 * - live: trong giờ học, tính cả 15 phút trước và sau.
 * - over: đã học xong, còn sửa được tới hết ngày thứ `editDays` sau ngày học.
 * - locked: quá hạn sửa.
 */
export type MarkingTime = "early" | "live" | "over" | "locked";

function at(date: Date, time: string): number {
  const [hour, minute] = normalizeHHMM(time).split(":").map(Number);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute).getTime();
}

/** Giờ dạng "HH:mm", theo giờ máy. Giờ sai thì coi như chưa tới. */
export function markingTime(
  date: Date,
  { startTime, endTime }: { startTime: string; endTime: string },
  editDays: number,
  now: Date = new Date(),
): MarkingTime {
  const start = at(date, startTime);
  const end = at(date, endTime);
  if (!(now.getTime() >= start - MARGIN_MS) || Number.isNaN(end)) return "early";
  if (now.getTime() <= end + MARGIN_MS) return "live";
  const locked = addDays(lastEditDay(date, editDays), 1);
  return now < locked ? "over" : "locked";
}

export const hasEnded = (date: Date, endTime: string, now: Date = new Date()) =>
  now.getTime() >= at(date, endTime);

/** 0 giờ của ngày cuối cùng còn sửa được. */
export const lastEditDay = (date: Date, editDays: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + editDays);
