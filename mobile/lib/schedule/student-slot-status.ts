/**
 * Status of one fixed timetable slot for a student / parent.
 * Order: BE attendance record > "Nghỉ" (cancelled session) > "Đang học"
 * (only with an approved Session at that slot, while it runs) > nothing.
 * The app never infers "Vắng": GET /attendance?studentId already returns the
 * server's automatic absences (approved, ended sessions, from enrolment on).
 * Pending sessions, days without a real session, days before the student
 * joined: no status.
 */
import { normalizeHHMM, slotKey } from "./cancelled-slots";

/** "no_status": the slot has ended with no record (show no label, never "Vắng"). */
export type SlotStatus =
  | "present"
  | "absent"
  | "late"
  | "excused"
  | "cancelled"
  | "in_progress"
  | "no_status";

const RECORD_STATUSES = new Set(["present", "absent", "late", "excused"]);

const refId = (v: any): string =>
  v && typeof v === "object" ? String(v._id ?? v.$oid ?? "") : v ? String(v) : "";

const toHHMM = (d: Date) => `${d.getHours()}:${d.getMinutes()}`;

/** slotKey → status from attendance records (sessionId populated with startTime, classId). */
export function attendanceSlotIndex(records: any[] | undefined | null): Map<string, string> {
  const index = new Map<string, string>();
  for (const r of records ?? []) {
    if (!r || !RECORD_STATUSES.has(r.status)) continue;
    const session = r.sessionId && typeof r.sessionId === "object" ? r.sessionId : null;
    if (!session?.startTime || session.status === "cancelled") continue;
    const classId = refId(session.classId) || refId(r.classId);
    const start = new Date(session.startTime);
    if (!classId || Number.isNaN(start.getTime())) continue;
    const key = slotKey(classId, start, toHHMM(start));
    if (!index.has(key)) index.set(key, r.status);
  }
  return index;
}

/** Slot keys of approved sessions (GET /sessions/student). */
export function approvedSlotKeys(sessions: any[] | undefined | null): Set<string> {
  const keys = new Set<string>();
  for (const s of sessions ?? []) {
    if (String(s?.status ?? "").toLowerCase() !== "approved") continue;
    const classId = refId(s.classId);
    const start = s.startTime ? new Date(s.startTime) : null;
    if (!classId || !start || Number.isNaN(start.getTime())) continue;
    keys.add(slotKey(classId, start, toHHMM(start)));
  }
  return keys;
}

const at = (date: Date, hhmm: string): Date | null => {
  const t = normalizeHHMM(hhmm);
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  const d = new Date(date);
  d.setHours(h, m, 0, 0);
  return d;
};

export function studentSlotStatus(
  slot: { classId: string; date: Date; startTime: string; endTime: string },
  ctx: {
    attendance: Map<string, string>;
    cancelled: Map<string, string>;
    approved: Set<string>;
    now?: Date;
  },
): SlotStatus | undefined {
  const key = slotKey(slot.classId, slot.date, slot.startTime);
  const recorded = ctx.attendance.get(key);
  if (recorded) return recorded as SlotStatus;
  if (ctx.cancelled.has(key)) return "cancelled";
  const now = ctx.now ?? new Date();
  const start = at(slot.date, slot.startTime);
  const end = at(slot.date, slot.endTime);
  if (ctx.approved.has(key) && start && end && now >= start && now < end) {
    return "in_progress";
  }
  // Ended without a record: no label (pending session, no real session,
  // before the student joined…). Upcoming: undefined → "Sắp tới".
  if (end && now >= end) return "no_status";
  return undefined;
}
