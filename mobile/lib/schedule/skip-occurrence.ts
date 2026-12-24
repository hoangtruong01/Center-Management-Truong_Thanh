/**
 * Admin "Nghỉ buổi này" / "Khôi phục buổi" on a fixed timetable slot.
 * - POST /sessions/skip-occurrence { classId, date: "YYYY-MM-DD" (VN day),
 *   startTime: "HH:mm", reason (trim, 1–200) } — admin only. Calling it again
 *   for the same slot returns the same session. BE notifies students, parents
 *   and the teacher; the app sends nothing.
 *   Errors: 400 SESSION_NOT_IN_SCHEDULE, 409 SESSION_ALREADY_HELD, 404 class.
 * - Restore: PATCH /sessions/:id { status: "approved" } (409 if another active
 *   session already holds the slot).
 * Both are hidden once the slot has started, and for make-up/exam sessions.
 */
import { localDateKey, normalizeHHMM } from "./cancelled-slots";

export const SKIP_REASON_MAX = 200;
export const SKIP_NOTICE = "Học sinh, phụ huynh và giáo viên sẽ nhận thông báo";
export const MSG_REASON_REQUIRED = "Cần nhập lý do nghỉ";
export const MSG_REASON_TOO_LONG = `Lý do nghỉ tối đa ${SKIP_REASON_MAX} ký tự`;

export function skipReasonError(reason: string | null | undefined): string | null {
  const r = (reason ?? "").trim();
  if (!r) return MSG_REASON_REQUIRED;
  if (r.length > SKIP_REASON_MAX) return MSG_REASON_TOO_LONG;
  return null;
}

export function skipOccurrenceBody(p: {
  classId: string;
  date: Date;
  startTime: string;
  reason: string;
}): { classId: string; date: string; startTime: string; reason: string } {
  return {
    classId: p.classId,
    date: localDateKey(p.date),
    startTime: normalizeHHMM(p.startTime),
    reason: p.reason.trim(),
  };
}

export const RESTORE_BODY = { status: "approved" } as const;

export interface SlotLike {
  isIrregular?: boolean;
  isCancelledSlot?: boolean;
  cancelledSessionId?: string;
  startTime: string;
}

/** Slot start on that day (local time), or null when the time is unreadable. */
export function slotStart(date: Date, startTime: string): Date | null {
  const t = normalizeHHMM(startTime);
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  const d = new Date(date);
  d.setHours(h, m, 0, 0);
  return d;
}

const notStarted = (date: Date, startTime: string, now: Date) => {
  const start = slotStart(date, startTime);
  return !!start && start.getTime() > now.getTime();
};

/** "Nghỉ buổi này": admin, fixed slot, not cancelled yet, not started. */
export function canSkipSlot(isAdmin: boolean, slot: SlotLike | null | undefined, date: Date, now = new Date()): boolean {
  return !!slot && isAdmin && !slot.isIrregular && !slot.isCancelledSlot && notStarted(date, slot.startTime, now);
}

/** "Khôi phục buổi": admin, fixed slot cancelled with a known session, not started. */
export function canRestoreSlot(isAdmin: boolean, slot: SlotLike | null | undefined, date: Date, now = new Date()): boolean {
  return (
    !!slot &&
    isAdmin &&
    !slot.isIrregular &&
    !!slot.isCancelledSlot &&
    !!slot.cancelledSessionId &&
    notStarted(date, slot.startTime, now)
  );
}
