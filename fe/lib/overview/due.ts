/** Hạn của bài tập và học phí. Cả hai ngày đều theo đồng hồ Việt Nam (vnClock). */
import type { TagTone } from "@/lib/overview/lessons";
import { dayName, hhmm, minutesOf } from "@/lib/overview/today";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;

export interface DueLabel {
  text: string;
  tone: TagTone;
}

/** "Quá hạn 2 ngày", "Còn 4 giờ", "Còn 3 ngày". */
export function dueLabel(due: Date, now: Date): DueLabel {
  const left = due.getTime() - now.getTime();
  if (left < 0) {
    const days = dayNumber(now) - dayNumber(due);
    return { text: days ? `Quá hạn ${days} ngày` : "Quá hạn", tone: "red" };
  }
  if (left < HOUR) return { text: `Còn ${Math.max(1, Math.floor(left / 60_000))} phút`, tone: "red" };
  if (left < DAY) return { text: `Còn ${Math.floor(left / HOUR)} giờ`, tone: "red" };
  const days = dayNumber(due) - dayNumber(now);
  return { text: `Còn ${days} ngày`, tone: days <= 3 ? "amber" : "gray" };
}

/** Học phí tính tới hết ngày hạn nộp. */
export const feeDueLabel = (day: Date, now: Date): DueLabel =>
  dueLabel(new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59, 999), now);

/** "hạn 21:00 hôm nay", "hạn 21:00 thứ Ba 29/12" */
export const dueText = (due: Date, now: Date) => `hạn ${hhmm(minutesOf(due))} ${dayName(due, now)}`;
