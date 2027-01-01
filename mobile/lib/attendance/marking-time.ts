/**
 * When a teacher may mark a lesson (ATT-02): from 15 minutes before it starts
 * to the end of the 7th day after it. The server has the last word on saving.
 */
import { normalizeHHMM } from "@/lib/schedule/cancelled-slots";

/** GET /attendance/rules */
export interface AttendanceRules {
  remindMinutes: number;
  graceMinutes: number;
  editDays: number;
}

/** Used until the server answers, and with a server that has no rules. */
export const DEFAULT_EDIT_DAYS = 7;
const AROUND_MS = 15 * 60_000;

/** early: not yet · live: during the lesson, 15 minutes around · over: still open · locked: too old */
export type MarkingTime = "early" | "live" | "over" | "locked";

const at = (day: Date, hhmm: string): Date | null => {
  const t = normalizeHHMM(hhmm);
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
};

export function markingTime(
  day: Date,
  lesson: { startTime: string; endTime: string },
  now: Date,
  editDays = DEFAULT_EDIT_DAYS,
): MarkingTime {
  const start = at(day, lesson.startTime);
  const end = at(day, lesson.endTime);
  if (!start || !end || now.getTime() < start.getTime() - AROUND_MS) return "early";
  if (now.getTime() <= end.getTime() + AROUND_MS) return "live";
  const locked = new Date(day.getFullYear(), day.getMonth(), day.getDate() + editDays + 1);
  return now < locked ? "over" : "locked";
}

/**
 * "21:30": when the server marks absent the students left out of a lesson that
 * has ended; null when it is not waiting to do so. Only an approved session is
 * marked that way, never a weekly slot without one.
 */
export function autoAbsentTime(
  day: Date,
  lesson: { endTime: string; sessionId?: string; sessionStatus?: string },
  now: Date,
  rules: AttendanceRules | null,
): string | null {
  const end = at(day, lesson.endTime);
  const approved = !!lesson.sessionId && (lesson.sessionStatus ?? "approved") === "approved";
  if (!rules || !end || !approved || now < end) return null;
  const absent = new Date(end.getTime() + rules.graceMinutes * 60_000);
  if (now >= absent) return null;
  return normalizeHHMM(`${absent.getHours()}:${absent.getMinutes()}`);
}
