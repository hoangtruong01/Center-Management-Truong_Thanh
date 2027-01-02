/**
 * When a teacher may mark a lesson (ATT-06): the first 60 minutes, then again
 * from 15 minutes before the end to 30 minutes after it. The server sends the
 * windows of each lesson; the app only counts them when it does not.
 */
import { formatDateVN, formatTimeVN, toDate } from "@/lib/format/date";
import { normalizeHHMM } from "@/lib/schedule/cancelled-slots";

/** GET /attendance/rules */
export interface AttendanceRules {
  firstWindowMinutes: number;
  reopenBeforeEndMinutes: number;
  closeAfterEndMinutes: number;
}

/** Used until the server answers, and with a server that has no such rules. */
export const DEFAULT_RULES: AttendanceRules = {
  firstWindowMinutes: 60,
  reopenBeforeEndMinutes: 15,
  closeAfterEndMinutes: 30,
};

/** paused: between the two windows, the list is only shown · locked: for good */
export type MarkingState = "not_open" | "open" | "paused" | "locked";

export interface MarkingWindow {
  opensAt: Date;
  closesAt: Date;
}

export interface Marking {
  windows: MarkingWindow[];
  /** What the server said, and when it was read: right even when the phone's clock is not. */
  said?: { state: MarkingState; at: Date };
}

const MINUTE = 60_000;
const STATES: MarkingState[] = ["not_open", "open", "paused", "locked"];

/** That day at "18:00" in Vietnam, whatever the phone's time zone. */
const at = (day: Date, hhmm: string): number | null => {
  const t = normalizeHHMM(hhmm);
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  return Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), h - 7, m);
};

/** Counted by the app. Two windows that touch or overlap are one. */
export function lessonMarking(
  day: Date,
  lesson: { startTime: string; endTime: string },
  rules: AttendanceRules = DEFAULT_RULES,
): Marking {
  const start = at(day, lesson.startTime);
  const end = at(day, lesson.endTime);
  if (start === null || end === null) return { windows: [] };
  const firstEnd = start + rules.firstWindowMinutes * MINUTE;
  const reopen = Math.max(start, end - rules.reopenBeforeEndMinutes * MINUTE);
  const close = end + rules.closeAfterEndMinutes * MINUTE;
  const spans = reopen <= firstEnd ? [[start, Math.max(firstEnd, close)]] : [[start, firstEnd], [reopen, close]];
  return { windows: spans.map(([from, to]) => ({ opensAt: new Date(from), closesAt: new Date(to) })) };
}

/** `marking` of a lesson's attendance list; null with a server that does not send it. */
export function readMarking(data: any, now = new Date()): Marking | null {
  const sent = data?.marking;
  if (STATES.includes(sent?.state)) {
    const windows = (Array.isArray(sent.windows) ? sent.windows : []).flatMap((w: any) => {
      const opensAt = toDate(w?.opensAt);
      const closesAt = toDate(w?.closesAt);
      return opensAt && closesAt ? [{ opensAt, closesAt }] : [];
    });
    return { windows, said: { state: sent.state, at: now } };
  }
  return data?.locked === true ? { windows: [], said: { state: "locked", at: now } } : null;
}

/** The server's word holds until the next opening or closing time goes by. Closed exactly at closing time. */
export function stateOf({ windows, said }: Marking, now: Date): MarkingState {
  if (said && !windows.some((w) => [w.opensAt, w.closesAt].some((t) => t > said.at && t <= now))) return said.state;
  if (windows.some((w) => now >= w.opensAt && now < w.closesAt)) return "open";
  if (!windows.length || now < windows[0].opensAt) return "not_open";
  return now < windows[windows.length - 1].opensAt ? "paused" : "locked";
}

/** "19:45", with the day when it is not today. */
export const clockText = (time: Date, now: Date): string => {
  const day = formatDateVN(time);
  return day === formatDateVN(now) ? formatTimeVN(time) : `${formatTimeVN(time)} ngày ${day}`;
};

export const nextWindow = ({ windows }: Marking, now: Date): MarkingWindow | undefined =>
  windows.find((w) => w.opensAt > now) ?? windows[windows.length - 1];

/** The window marked in now, or the last one when the clocks do not agree. */
const openWindow = ({ windows }: Marking, now: Date): MarkingWindow | undefined =>
  windows.find((w) => now < w.closesAt) ?? windows[windows.length - 1];

/** One line for the teacher; "" when the time is not known. */
export function markingText(marking: Marking, now: Date): string {
  const state = stateOf(marking, now);
  if (state === "locked") {
    const last = marking.windows[marking.windows.length - 1];
    return last ? `Đã khoá lúc ${clockText(last.closesAt, now)}` : "Đã khoá điểm danh";
  }
  if (state === "open") {
    const open = openWindow(marking, now);
    return open ? `Đóng lúc ${clockText(open.closesAt, now)}` : "";
  }
  const next = nextWindow(marking, now);
  if (!next) return state === "paused" ? "Đang tạm đóng điểm danh" : "Chưa đến giờ điểm danh";
  const time = clockText(next.opensAt, now);
  return state === "paused" ? `Mở lại lúc ${time} để sửa` : `Điểm danh mở lúc ${time}`;
}

/**
 * "20:30": when the server marks absent the students left out of a lesson that
 * has ended; null when it is not waiting to do so. Only an approved session is
 * marked that way, never a weekly slot without one.
 */
export function autoAbsentTime(
  day: Date,
  lesson: { endTime: string; sessionId?: string; sessionStatus?: string },
  now: Date,
  marking: Marking,
): string | null {
  const end = at(day, lesson.endTime);
  const approved = !!lesson.sessionId && (lesson.sessionStatus ?? "approved") === "approved";
  if (!approved || end === null || now.getTime() < end || stateOf(marking, now) !== "open") return null;
  const open = openWindow(marking, now);
  return open ? formatTimeVN(open.closesAt) : null;
}
