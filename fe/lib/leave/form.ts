import { toLocalDateString } from "@/lib/date";
import { LEAVE_DAYS_MAX, type LeaveLesson, type LeaveReason } from "@/lib/leave/api";
import { vnClock } from "@/lib/overview/vn-clock";
import { addDays } from "@/lib/schedule/week";

/** Ngày theo giờ Việt Nam, YYYY-MM-DD. */
export const vnDay = (time: string | number | Date) => toLocalDateString(vnClock(time));

export const lessonKey = (lesson: Pick<LeaveLesson, "classId" | "startTime">) =>
  `${lesson.classId}|${new Date(lesson.startTime).getTime()}`;

/** Ngày cuối được chọn khi đơn bắt đầu từ `from`. */
export const lastDay = (from: string) =>
  toLocalDateString(addDays(new Date(`${from}T12:00:00`), LEAVE_DAYS_MAX - 1));

/** Ngày đầu của danh sách buổi: hôm nay, hoặc ngày của buổi vừa bấm khi buổi đó nằm ngoài 14 ngày tới. */
export function firstDay(lessonStart: string | undefined, now: number): string {
  const today = vnDay(now);
  if (!lessonStart) return today;
  const day = vnDay(lessonStart);
  return day < today || day > lastDay(today) ? day : today;
}

export interface DayRange {
  from: string;
  to: string;
}

/** Đổi ngày đầu thì ngày cuối đi theo, để khoảng ngày không ngược và không quá 14 ngày. */
export function moveStart({ to }: DayRange, from: string): DayRange {
  if (to < from) return { from, to: from };
  return { from, to: to > lastDay(from) ? lastDay(from) : to };
}

export interface LeaveErrors {
  lessons?: string;
  reason?: string;
  note?: string;
}

export function checkLeave(draft: {
  lessons: LeaveLesson[];
  reason: LeaveReason | null;
  note: string;
}): LeaveErrors {
  const errors: LeaveErrors = {};
  if (!draft.lessons.length) errors.lessons = "Hãy chọn ít nhất một buổi.";
  if (!draft.reason) errors.reason = "Hãy chọn lý do.";
  if (draft.reason === "other" && !draft.note.trim()) errors.note = "Hãy ghi rõ lý do xin nghỉ.";
  return errors;
}

/** Mỗi lớp một đơn. */
export const classCount = (lessons: LeaveLesson[]) => new Set(lessons.map((l) => l.classId)).size;
