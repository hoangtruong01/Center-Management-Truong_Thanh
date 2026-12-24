/**
 * Admin attendance, "Theo buổi học" view. Sessions come from
 * GET /sessions/schedule?startDate&endDate (one week at a time), which for
 * staff populates classId {name, subject, teacherId{name}} and teacherId {name}.
 * Session status in BE: pending | approved | cancelled (default pending).
 */

export type SessionStatusKey = "done" | "ongoing" | "upcoming" | "pending" | "cancelled";

export interface SessionStatusView {
  key: SessionStatusKey;
  label: string;
  color: string;
  bg: string;
  gradient: [string, string];
}

const VIEWS: Record<SessionStatusKey, SessionStatusView> = {
  done: { key: "done", label: "Đã học", color: "#059669", bg: "#D1FAE5", gradient: ["#10B981", "#059669"] },
  ongoing: { key: "ongoing", label: "Đang học", color: "#0D9488", bg: "#CCFBF1", gradient: ["#14B8A6", "#0D9488"] },
  upcoming: { key: "upcoming", label: "Sắp học", color: "#2563EB", bg: "#DBEAFE", gradient: ["#3B82F6", "#2563EB"] },
  pending: { key: "pending", label: "Chờ duyệt", color: "#B45309", bg: "#FEF3C7", gradient: ["#F59E0B", "#D97706"] },
  cancelled: { key: "cancelled", label: "Đã huỷ", color: "#DC2626", bg: "#FEE2E2", gradient: ["#EF4444", "#DC2626"] },
};

const time = (v: unknown): number => {
  const t = v ? new Date(v as string).getTime() : NaN;
  return Number.isFinite(t) ? t : NaN;
};

/**
 * approved + ended → "Đã học"; approved + running → "Đang học";
 * approved + not started → "Sắp học"; pending (or missing) → "Chờ duyệt";
 * cancelled → "Đã huỷ".
 */
export function sessionStatusOf(
  s: { status?: string | null; startTime?: string; endTime?: string },
  now: Date = new Date(),
): SessionStatusView {
  if (s.status === "cancelled") return VIEWS.cancelled;
  if (s.status !== "approved") return VIEWS.pending;
  const n = now.getTime();
  const end = time(s.endTime);
  const start = time(s.startTime);
  if (Number.isFinite(end) && end <= n) return VIEWS.done;
  if (Number.isFinite(start) && start <= n) return VIEWS.ongoing;
  return VIEWS.upcoming;
}

type Ref = { _id?: string; name?: string; fullName?: string } | string | null | undefined;
type SessionLike = {
  classId?: Ref | { _id?: string; name?: string; teacherId?: Ref };
  teacherId?: Ref;
};

const refId = (v: any): string =>
  v && typeof v === "object" ? String(v._id ?? "") : v ? String(v) : "";

export function sessionClassId(s: SessionLike): string {
  return refId(s.classId);
}

export function sessionClassName(s: SessionLike): string {
  const c: any = s.classId;
  return (c && typeof c === "object" && c.name) || "Không có lớp";
}

/** Session teacher (substitute) first, then the class teacher. */
export function sessionTeacherName(s: SessionLike): string | null {
  const pick = (v: any): string | null =>
    v && typeof v === "object" ? v.fullName ?? v.name ?? null : null;
  const c: any = s.classId;
  return pick(s.teacherId) ?? (c && typeof c === "object" ? pick(c.teacherId) : null);
}

// ---- dates (local time, "YYYY-MM-DD" strings like the screen's selectedDate)

const pad = (n: number) => String(n).padStart(2, "0");

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function shiftDateKey(key: string, days: number): string {
  const d = fromDateKey(key);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

export interface DateRange {
  start: Date;
  end: Date;
}

/** Whole local day. */
export function dayRange(key: string): DateRange {
  const start = fromDateKey(key);
  const end = new Date(start);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

/** Monday 00:00 → Sunday 23:59:59.999 of the week containing `key`. */
export function weekRange(key: string): DateRange {
  const start = fromDateKey(key);
  const back = (start.getDay() + 6) % 7; // Mon=0 … Sun=6
  start.setDate(start.getDate() - back);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

/** "16/12 – 22/12/2026" */
export function weekLabel(range: DateRange): string {
  const s = range.start;
  const e = range.end;
  return `${pad(s.getDate())}/${pad(s.getMonth() + 1)} – ${pad(e.getDate())}/${pad(e.getMonth() + 1)}/${e.getFullYear()}`;
}

/** Query for GET /sessions/schedule. */
export function scheduleParams(range: DateRange): { startDate: string; endDate: string } {
  return { startDate: range.start.toISOString(), endDate: range.end.toISOString() };
}
