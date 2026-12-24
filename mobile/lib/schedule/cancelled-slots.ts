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
  _id?: unknown;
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

// ---- loading cancelled sessions for students / parents ----------------------

/**
 * One week of cancelled sessions per viewer. A parent gets the cancellations
 * of ALL their children in one call (BE scopes /sessions/schedule to the
 * parent), so the key is the signed-in user + week, not the selected child:
 * switching child reuses it.
 */
export function cancelledCacheKey(userId: string, weekStartISO: string): string {
  return `${userId}|${weekStartISO}`;
}

export type CancelledFetch = () => Promise<unknown[]>;

/**
 * Cached list unless `force` (pull to refresh). On a network/server error keep
 * what we had (this week's cache, else the previous list): dropping it would
 * turn past "Nghỉ" slots back into an automatic "Vắng".
 */
export async function loadCancelledSessions(
  cache: Map<string, unknown[]>,
  key: string,
  fetcher: CancelledFetch,
  previous: unknown[],
  force = false,
): Promise<unknown[]> {
  if (!force && cache.has(key)) return cache.get(key)!;
  try {
    const data = await fetcher();
    const list = Array.isArray(data) ? data : [];
    cache.set(key, list);
    return list;
  } catch {
    return cache.get(key) ?? previous;
  }
}

/** slotKey → id of the cancelled session (for "Khôi phục buổi"). */
export function cancelledSessionIdIndex(sessions: SessionLike[] | undefined | null): Map<string, string> {
  const index = new Map<string, string>();
  for (const s of sessions ?? []) {
    if (String(s?.status ?? "").toLowerCase() !== "cancelled") continue;
    const id = refId(s._id);
    const classId = refId(s.classId);
    const start = s.startTime ? new Date(s.startTime) : null;
    if (!id || !classId || !start || Number.isNaN(start.getTime())) continue;
    index.set(slotKey(classId, start, `${start.getHours()}:${start.getMinutes()}`), id);
  }
  return index;
}
