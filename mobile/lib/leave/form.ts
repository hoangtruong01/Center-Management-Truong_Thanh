import { addDays, vnClock } from "@/lib/home/vn-clock";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { LEAVE_DAYS_MAX, type LeaveLesson, type LeaveReason } from "./api";
import { vnDay } from "./text";

/** "days": every lesson between two days. */
export type LeaveMode = "pick" | "days";

export const lessonKey = (l: Pick<LeaveLesson, "classId" | "startTime">) => `${l.classId}|${+new Date(l.startTime)}`;

export const dayOf = (key: string): Date => new Date(`${key}T12:00:00`);

/** Last day one sending may reach when it starts on `from`. */
export const lastDay = (from: string): string => localDateKey(addDays(dayOf(from), LEAVE_DAYS_MAX - 1));

/** First day of the lessons offered: today, or the lesson's own day when the form opens on one out of reach. */
export function firstDay(lessonStart: string | undefined, now: number): string {
  const today = localDateKey(vnClock(now));
  if (!lessonStart || Number.isNaN(+new Date(lessonStart))) return today;
  const day = vnDay(lessonStart);
  return day < today || day > lastDay(today) ? day : today;
}

/** The other end follows, so the range is never upside down nor too long. */
export function moveRange(range: { from: string; to: string }, end: "from" | "to", day: string) {
  if (end === "to") return { from: range.from, to: day < range.from ? range.from : day > lastDay(range.from) ? lastDay(range.from) : day };
  return { from: day, to: range.to < day ? day : range.to > lastDay(day) ? lastDay(day) : range.to };
}

export interface LeaveErrors {
  lessons?: string;
  reason?: string;
  note?: string;
}

export function checkLeave(draft: { lessons: LeaveLesson[]; reason: LeaveReason | null; note: string }): LeaveErrors {
  return {
    ...(draft.lessons.length ? {} : { lessons: "Hãy chọn ít nhất một buổi." }),
    ...(draft.reason ? {} : { reason: "Hãy chọn lý do." }),
    ...(draft.reason === "other" && !draft.note.trim() ? { note: "Hãy ghi rõ lý do xin nghỉ." } : {}),
  };
}

/** The server makes one request per class. */
export const classCount = (lessons: LeaveLesson[]): number => new Set(lessons.map((l) => l.classId)).size;
