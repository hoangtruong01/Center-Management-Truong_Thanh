/**
 * Status of one timetable row for a student / parent.
 * Order: BE attendance record > "Nghỉ" (cancelled session) > "Đang học"
 * (only with an approved session, while it runs) > nothing.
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

const statusOf = (s: any) => String(s?.status ?? "").toLowerCase();

export interface AttendanceIndex {
  bySession: Map<string, string>;
  /** Class + day + start time, for rows whose session is not known. */
  bySlot: Map<string, string>;
}

/** Attendance records (sessionId populated with startTime, classId, or a raw id). */
export function attendanceIndex(records: any[] | undefined | null): AttendanceIndex {
  const bySession = new Map<string, string>();
  const bySlot = new Map<string, string>();
  for (const r of records ?? []) {
    if (!r || !RECORD_STATUSES.has(r.status)) continue;
    const session = r.sessionId && typeof r.sessionId === "object" ? r.sessionId : null;
    if (statusOf(session) === "cancelled") continue;
    const id = refId(r.sessionId);
    if (id && !bySession.has(id)) bySession.set(id, r.status);
    const classId = refId(session?.classId) || refId(r.classId);
    const start = new Date(session?.startTime);
    if (!classId || Number.isNaN(start.getTime())) continue;
    const key = slotKey(classId, start, `${start.getHours()}:${start.getMinutes()}`);
    if (!bySlot.has(key)) bySlot.set(key, r.status);
  }
  return { bySession, bySlot };
}

const at = (date: Date, hhmm: string): Date | null => {
  const t = normalizeHHMM(hhmm);
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  const d = new Date(date);
  d.setHours(h, m, 0, 0);
  return d;
};

/** startTime / endTime: the ones on screen (the real session's when there is one). */
export function studentSlotStatus(
  row: { classId: string; date: Date; startTime: string; endTime: string; session?: any },
  attendance: AttendanceIndex,
  now = new Date(),
): SlotStatus | undefined {
  // With a session, only its own record: a makeup at the same hour is another lesson
  const recorded = row.session
    ? attendance.bySession.get(refId(row.session._id))
    : attendance.bySlot.get(slotKey(row.classId, row.date, row.startTime));
  if (recorded) return recorded as SlotStatus;
  if (statusOf(row.session) === "cancelled") return "cancelled";
  const start = at(row.date, row.startTime);
  const end = at(row.date, row.endTime);
  if (statusOf(row.session) === "approved" && start && end && now >= start && now < end) {
    return "in_progress";
  }
  // Ended without a record: no label (pending session, no real session,
  // before the student joined…). Upcoming: undefined → "Sắp tới".
  if (end && now >= end) return "no_status";
  return undefined;
}
