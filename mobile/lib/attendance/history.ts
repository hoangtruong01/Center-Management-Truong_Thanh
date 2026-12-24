import api from "@/lib/api";
import { fetchAttendanceStreak, type AttendanceStreak } from "./streak";

/**
 * Attendance screen (approved draft (3) "Chuyên cần" for students/parents).
 *
 * APIs (student: no studentId, parent: studentId of the child; BE f9d6ce3):
 * - GET /attendance/statistics[?classId] → { present, absent, late, excused,
 *   total, rate } with rate = (present + late) / total. Shown exactly as
 *   returned (never recomputed here: one source of truth). 404 = no access.
 * - GET /attendance?from=YYYY-MM-DD&to=YYYY-MM-DD (Vietnam days, both ends
 *   included, ≤ 366 days) → records { status, note, sessionId: { startTime,
 *   endTime, status, classId: { _id, name } } }. Loaded per month viewed.
 *   400 codes: ATTENDANCE_INVALID_DATE / _INVALID_RANGE / _RANGE_TOO_LARGE.
 * - GET /attendance/streak (see streak.ts).
 */

export type AttendanceStatus = "present" | "absent" | "late" | "excused";

export interface AttendanceStats {
  present: number;
  absent: number;
  late: number;
  total: number;
  /** As returned by the server (0–100). */
  rate: number;
  /** Only when the server sends it. */
  excused?: number;
}

export interface AttendanceRow {
  id: string;
  status: AttendanceStatus;
  /** Session start (or record date when the session is missing). */
  date: Date;
  endDate: Date | null;
  classId: string | null;
  className: string;
  note: string | null;
  autoAbsent: boolean;
}

/** BE attendance.service AUTO_ABSENT_NOTE */
export const AUTO_ABSENT_NOTE =
  "Hệ thống tự động đánh vắng do giáo viên không điểm danh.";

const STATUSES: AttendanceStatus[] = ["present", "absent", "late", "excused"];
const isCount = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;

export function parseStats(data: any): AttendanceStats | null {
  if (!data) return null;
  const { present, absent, late, total, rate, excused } = data;
  if (![present, absent, late, total, rate].every(isCount)) return null;
  return {
    present,
    absent,
    late,
    total,
    rate,
    ...(isCount(excused) ? { excused } : {}),
  };
}

const idOf = (v: any): string | null => {
  if (!v) return null;
  if (typeof v === "object") return v._id ? String(v._id) : null;
  return String(v);
};

/** Records of cancelled sessions and unknown statuses are dropped. */
export function normalizeRecords(raw: any): AttendanceRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: AttendanceRow[] = [];
  for (const r of raw) {
    if (!r || !STATUSES.includes(r.status)) continue;
    const session = r.sessionId && typeof r.sessionId === "object" ? r.sessionId : null;
    if (session?.status === "cancelled") continue;
    const date = new Date(session?.startTime ?? r.createdAt);
    if (Number.isNaN(date.getTime())) continue;
    const end = session?.endTime ? new Date(session.endTime) : null;
    const cls = session?.classId;
    const note = typeof r.note === "string" && r.note.trim() ? r.note.trim() : null;
    rows.push({
      id: String(r._id ?? `${idOf(session)}-${date.getTime()}`),
      status: r.status,
      date,
      endDate: end && !Number.isNaN(end.getTime()) ? end : null,
      classId: idOf(cls),
      className: (cls && typeof cls === "object" && cls.name) || "Lớp học",
      note,
      autoAbsent: note === AUTO_ABSENT_NOTE,
    });
  }
  return rows.sort((a, b) => b.date.getTime() - a.date.getTime());
}

// ---------- Vietnam time (UTC+7, no DST) ----------

const VN_OFFSET_MS = 7 * 3600 * 1000;
const vnParts = (d: Date) => {
  const v = new Date(d.getTime() + VN_OFFSET_MS);
  return {
    year: v.getUTCFullYear(),
    month: v.getUTCMonth() + 1,
    day: v.getUTCDate(),
    weekday: v.getUTCDay(),
    hour: v.getUTCHours(),
    minute: v.getUTCMinutes(),
  };
};

/** "YYYY-MM" in Vietnam time. */
export function monthKey(d: Date): string {
  const p = vnParts(d);
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
}

export function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

export function monthLabel(key: string): string {
  const [y, m] = key.split("-");
  return `Tháng ${Number(m)}/${y}`;
}

const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "T2 21/12" */
export function dayLabel(d: Date): string {
  const p = vnParts(d);
  return `${WEEKDAYS[p.weekday]} ${pad(p.day)}/${pad(p.month)}`;
}

/** "18:00" */
export function timeLabel(d: Date): string {
  const p = vnParts(d);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

// ---------- Filtering / summaries ----------

export function classesOf(rows: AttendanceRow[]): { id: string; name: string }[] {
  const map = new Map<string, string>();
  for (const r of rows) if (r.classId && !map.has(r.classId)) map.set(r.classId, r.className);
  return [...map].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

export function filterRows(
  rows: AttendanceRow[],
  opts: { month: string; classId?: string | null },
): AttendanceRow[] {
  return rows.filter(
    (r) => monthKey(r.date) === opts.month && (!opts.classId || r.classId === opts.classId),
  );
}

export function monthSummary(rows: AttendanceRow[]): string {
  const absent = rows.filter((r) => r.status === "absent").length;
  return absent > 0 ? `${rows.length} buổi · ${absent} vắng` : `${rows.length} buổi`;
}

/**
 * "Có phép" box value: the server number only (same scope as the other boxes).
 * null → box hidden (no real number available).
 */
export function excusedCount(stats: AttendanceStats | null): number | null {
  return stats && isCount(stats.excused) ? stats.excused : null;
}

/** First and last day of a "YYYY-MM" month, as the API expects. */
export function monthRange(key: string): { from: string; to: string } {
  const [y, m] = key.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

/** Adds the classes seen in `rows` to the known ones (chips stay stable across months). */
export function mergeClasses(
  known: { id: string; name: string }[],
  rows: AttendanceRow[],
): { id: string; name: string }[] {
  const map = new Map(known.map((c) => [c.id, c.name]));
  for (const c of classesOf(rows)) if (!map.has(c.id)) map.set(c.id, c.name);
  return [...map].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

/** "46/50 buổi" next to the server rate (attended incl. late / total). */
export function attendedText(stats: AttendanceStats): string {
  return `${stats.present + stats.late}/${stats.total} buổi`;
}

// ---------- Who is shown ----------

export type AttendanceTarget =
  | { kind: "self"; key: string }
  | { kind: "child"; studentId: string; key: string }
  | { kind: "no-child" }
  | { kind: "forbidden" };

export function attendanceTarget(input: {
  role?: string;
  userId?: string;
  selectedChildId?: string | null;
  childrenLoaded: boolean;
}): AttendanceTarget | null {
  if (input.role === "student" && input.userId) return { kind: "self", key: `self:${input.userId}` };
  if (input.role === "parent") {
    if (input.selectedChildId) {
      return { kind: "child", studentId: input.selectedChildId, key: `child:${input.selectedChildId}` };
    }
    return input.childrenLoaded ? { kind: "no-child" } : null; // null = still loading
  }
  return { kind: "forbidden" };
}

// ---------- Loading ----------

export type LoadTarget = Extract<AttendanceTarget, { kind: "self" | "child" }>;

export interface SummaryData {
  stats: AttendanceStats | null;
  streak: AttendanceStreak | null;
  failed: boolean;
  /** Server answered 404 (not your student / link removed / not your class). */
  forbidden: boolean;
  loadedAt: Date;
}

export interface MonthData {
  rows: AttendanceRow[] | null;
  failed: boolean;
  forbidden: boolean;
  /** Vietnamese message for the failure, when there is one. */
  message: string | null;
  loadedAt: Date;
}

export interface AttendanceFetchers {
  stats: (studentId?: string, classId?: string) => Promise<any>;
  records: (studentId: string | undefined, range: { from: string; to: string }) => Promise<any>;
  streak: (studentId?: string) => Promise<AttendanceStreak | null>;
}

const params = (o: Record<string, string | undefined>) => {
  const p: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) if (v) p[k] = v;
  return Object.keys(p).length ? p : undefined;
};

export const defaultFetchers: AttendanceFetchers = {
  stats: async (studentId, classId) =>
    (await api.get("/attendance/statistics", { params: params({ studentId, classId }) })).data,
  records: async (studentId, range) =>
    (await api.get("/attendance", { params: params({ studentId, ...range }) })).data,
  streak: (studentId) => fetchAttendanceStreak(studentId),
};

const statusOf = (e: any) => e?.response?.status;

/** Message for a failed month load (400 codes from BE f9d6ce3). */
export function monthErrorMessage(error: any): string {
  const code = error?.response?.data?.code;
  if (code === "ATTENDANCE_INVALID_DATE" || code === "ATTENDANCE_INVALID_RANGE") {
    return "Khoảng thời gian không hợp lệ.";
  }
  if (code === "ATTENDANCE_RANGE_TOO_LARGE") return "Chỉ xem được tối đa 1 năm mỗi lần.";
  return "Không tải được điểm danh tháng này.";
}

const studentIdOf = (t: LoadTarget) => (t.kind === "child" ? t.studentId : undefined);

/** Summary card (whole course, or one class) + streak. */
export async function loadSummary(
  target: LoadTarget,
  classId: string | null,
  fetchers: AttendanceFetchers = defaultFetchers,
): Promise<SummaryData> {
  const studentId = studentIdOf(target);
  const [s, k] = await Promise.allSettled([
    fetchers.stats(studentId, classId ?? undefined),
    fetchers.streak(studentId),
  ]);
  return {
    stats: s.status === "fulfilled" ? parseStats(s.value) : null,
    streak: k.status === "fulfilled" ? k.value : null,
    failed: s.status === "rejected",
    forbidden: s.status === "rejected" && statusOf(s.reason) === 404,
    loadedAt: new Date(),
  };
}

/** Records of one month (all classes; the class chip filters on screen). */
export async function loadMonth(
  target: LoadTarget,
  month: string,
  fetchers: AttendanceFetchers = defaultFetchers,
): Promise<MonthData> {
  try {
    const raw = await fetchers.records(studentIdOf(target), monthRange(month));
    return { rows: normalizeRecords(raw), failed: false, forbidden: false, message: null, loadedAt: new Date() };
  } catch (error) {
    return {
      rows: null,
      failed: true,
      forbidden: statusOf(error) === 404,
      message: monthErrorMessage(error),
      loadedAt: new Date(),
    };
  }
}

/**
 * Keeps only the latest request: a parent switching child fast must not see
 * the previous child's data arrive late.
 */
export function createLatestOnly() {
  let seq = 0;
  return async function run<T>(fn: () => Promise<T>): Promise<{ stale: boolean; value?: T; error?: unknown }> {
    const id = ++seq;
    try {
      const value = await fn();
      return { stale: id !== seq, value };
    } catch (error) {
      return { stale: id !== seq, error };
    }
  };
}
