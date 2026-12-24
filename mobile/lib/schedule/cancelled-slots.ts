/**
 * Fixed timetable slots come from class.schedule (weekly), not from Session
 * documents. When a Session for that class, day and start time is cancelled
 * (admin cancel, "huỷ + học bù", later "Nghỉ buổi này"), the fixed slot must
 * show "Nghỉ · <lý do>" instead of looking like a normal lesson.
 * Match: classId + local date + start time (HH:MM). End time and room are not
 * compared (a moved room or shortened slot is still the same lesson).
 */

const pad = (n: number) => String(n).padStart(2, "0");

/** "8:0" / "08:00" / "08:00:00" → "08:00"; "" when not a time. */
export function normalizeHHMM(t: string | undefined | null): string {
  const m = /^\s*(\d{1,2}):(\d{1,2})/.exec(t ?? "");
  if (!m) return "";
  return `${pad(Number(m[1]))}:${pad(Number(m[2]))}`;
}

export function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function slotKey(classId: string, date: Date, startTime: string): string {
  return `${classId}|${localDateKey(date)}|${normalizeHHMM(startTime)}`;
}

const refId = (v: any): string =>
  v && typeof v === "object" ? String(v._id ?? "") : v ? String(v) : "";

export interface SessionLike {
  classId?: unknown;
  startTime?: string;
  status?: string | null;
  cancelReason?: string | null;
}

/** slotKey → reason ("" when none) for every cancelled session with a class. */
export function cancelledSlotIndex(sessions: SessionLike[] | undefined | null): Map<string, string> {
  const index = new Map<string, string>();
  for (const s of sessions ?? []) {
    if (String(s?.status ?? "").toLowerCase() !== "cancelled") continue;
    const classId = refId(s.classId);
    const start = s.startTime ? new Date(s.startTime) : null;
    if (!classId || !start || Number.isNaN(start.getTime())) continue;
    const key = slotKey(classId, start, `${start.getHours()}:${start.getMinutes()}`);
    index.set(key, (s.cancelReason ?? "").trim());
  }
  return index;
}

/** Reason when the slot is cancelled ("" = cancelled without reason), else undefined. */
export function cancelledReason(
  index: Map<string, string>,
  classId: string,
  date: Date,
  startTime: string,
): string | undefined {
  return index.get(slotKey(classId, date, startTime));
}

/** "Nghỉ · Nghỉ lễ" or "Nghỉ". */
export function cancelledSlotLabel(reason?: string | null): string {
  const r = (reason ?? "").trim();
  return r ? `Nghỉ · ${r}` : "Nghỉ";
}

/** Fields a fixed slot gets when its lesson is cancelled. */
export function cancelledSlotFields(reason: string | undefined) {
  return reason === undefined
    ? {}
    : { sessionStatus: "cancelled", isCancelledSlot: true, cancelReason: reason };
}
