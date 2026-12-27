/**
 * Small date helpers shared by the schedule screens:
 * - a makeup / exam session puts a dot on the week strip too, not only the
 *   fixed weekly slots;
 * - a lesson that is over is never labelled "Sắp tới".
 */
import { normalizeHHMM } from "./cancelled-slots";
import { isRegular } from "./match-slots";
import type { Tone } from "@/lib/theme/colors";

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

interface ClassLike {
  _id: string;
  schedule?: { dayOfWeek: number; startTime: string; endTime: string }[];
}

const minutes = (hhmm: string) => {
  const [h, m] = normalizeHHMM(hhmm).split(":").map(Number);
  return h * 60 + m;
};

/**
 * Session to add next to the weekly slots: makeup, exam, or a regular lesson
 * moved to a time outside its class's timetable. A regular lesson that still
 * overlaps a weekly slot is that slot. Class not in the list: not added.
 */
export function isExtraSession(s: any, classes: ClassLike[]): boolean {
  if (!isRegular(s)) return true;
  if (String(s?.status ?? "").toLowerCase() === "cancelled") return false;
  const classId = String(s.classId?._id ?? s.classId ?? "");
  const cls = classes.find((c) => c._id === classId);
  const start = new Date(s.startTime);
  const end = new Date(s.endTime);
  if (!cls || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;
  const from = start.getHours() * 60 + start.getMinutes();
  const to = from + (end.getTime() - start.getTime()) / 60000;
  return !cls.schedule?.some(
    (slot) =>
      slot.dayOfWeek === start.getDay() && minutes(slot.startTime) < to && minutes(slot.endTime) > from,
  );
}

/** Approved extra session on that day (what students and parents may see). */
export function hasExtraSessionOn(
  sessions: any[] | null | undefined,
  date: Date,
  classes: ClassLike[] = [],
): boolean {
  return (sessions ?? []).some((s) => {
    if (!isExtraSession(s, classes)) return false;
    const status = String(s.status ?? "").toLowerCase();
    if (status === "pending" || status === "cancelled") return false;
    const start = new Date(s.startTime);
    return !Number.isNaN(start.getTime()) && sameDay(start, date);
  });
}

/**
 * Day mark for teacher / admin: a weekly slot of the listed classes, or a
 * makeup / exam session that is not cancelled (pending ones count: staff see
 * them in the day's list).
 */
export function hasStaffLessonOn(
  classes: { schedule?: { dayOfWeek: number }[] }[],
  extraSessions: any[],
  date: Date,
): boolean {
  if (classes.some((c) => c.schedule?.some((s) => s.dayOfWeek === date.getDay()))) return true;
  return extraSessions.some(
    (s) =>
      String(s?.status ?? "").toLowerCase() !== "cancelled" &&
      !!s?.startTime &&
      sameDay(new Date(s.startTime), date),
  );
}

/** The lesson on that day has already ended. Unreadable time: false. */
export function isSlotOver(date: Date, endTime: string, now = new Date()): boolean {
  const t = normalizeHHMM(endTime);
  if (!t) return false;
  const [h, m] = t.split(":").map(Number);
  const end = new Date(date);
  end.setHours(h, m, 0, 0);
  return now >= end;
}

/** Name of a session outside the weekly timetable. */
export const extraKind = (type?: string): string =>
  type === "exam" ? "Kiểm tra" : type === "makeup" ? "Học bù" : "Đổi giờ";

/** Its colour: red and green are kept for absent and present. */
export const extraTone = (type?: string): Tone => (type === "exam" ? "violet" : "brand");

/** Subject line, with "Học bù" / "Kiểm tra" / "Đổi giờ" for sessions outside the weekly timetable. */
export function subjectLine(item: {
  subject?: string;
  isIrregular?: boolean;
  sessionType?: string;
}): string {
  const kind = item.isIrregular ? extraKind(item.sessionType) : "";
  return [item.subject, kind].filter(Boolean).join(" · ");
}

/** First and last moment of the month, as ISO strings for the sessions API. */
export function monthRange(now = new Date()): { startDate: string; endDate: string } {
  return {
    startDate: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(),
    endDate: new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).toISOString(),
  };
}
