import api from "@/lib/api";
import { errorCode, friendlyError } from "@/lib/errors";
import { DASH, formatDateVN } from "@/lib/format/date";
import { colors } from "@/lib/theme/colors";

/**
 * "Cảnh báo vắng" (approved draft): students absent 3 sessions in a row, or
 * >= 20% (at least 2 absences) over the last 30 days, per (student, class).
 *
 * Server (BE b187929):
 * - GET /attendance/alerts?branchId=&classId=&limit= (admin, teacher of the class)
 *   → { windowDays, from, to, thresholds, total, byClass, items }.
 *   total and byClass count every row before `limit` (default 50, max 200).
 *   No classId: active classes only. parentPhone: admin only (no key for teachers).
 * - GET /attendance/class-summary?branchId=&classId= (default 30 days)
 *   → { from, to, items: [{ classId, …, rate (null when total = 0) }] }.
 * - Class out of scope / unknown: 404 { code: "NOT_FOUND" }. Older server
 *   without the route: 404 with no code → the feature is hidden.
 */

export const LIST_LIMIT = 200;
export const SUMMARY_LIMIT = 1;

export type AlertReason = "consecutive" | "rate";

export interface AlertItem {
  key: string;
  studentId: string;
  studentName: string;
  studentCode: string | null;
  /** undefined: not sent (teacher); null: admin, but no number on file. */
  parentPhone?: string | null;
  classId: string;
  className: string;
  branchId: string | null;
  reasons: AlertReason[];
  consecutiveAbsences: number;
  lastAbsentAt: string | null;
  absent: number;
  total: number;
  absentRate: number;
  attendanceRate: number | null;
}

export interface ClassCount {
  classId: string;
  className: string;
  count: number;
}

export interface AlertsData {
  windowDays: number;
  thresholds: { consecutiveAbsences: number; absentRatePercent: number };
  total: number;
  byClass: ClassCount[];
  items: AlertItem[];
}

export interface ClassSummary {
  classId: string;
  className: string;
  sessions: number;
  students: number;
  /** 0–100, null when the class has no attendance in the window. */
  rate: number | null;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v));
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function normalizeItem(raw: any): AlertItem {
  const reasons = (Array.isArray(raw?.reasons) ? raw.reasons : []).filter(
    (r: unknown): r is AlertReason => r === "consecutive" || r === "rate",
  );
  const item: AlertItem = {
    key: `${str(raw?.studentId)}_${str(raw?.classId)}`,
    studentId: str(raw?.studentId),
    studentName: str(raw?.studentName),
    studentCode: str(raw?.studentCode) || null,
    classId: str(raw?.classId),
    className: str(raw?.className),
    branchId: str(raw?.branchId) || null,
    reasons,
    consecutiveAbsences: num(raw?.consecutiveAbsences),
    lastAbsentAt: str(raw?.lastAbsentAt) || null,
    absent: num(raw?.absent),
    total: num(raw?.total),
    absentRate: num(raw?.absentRate),
    attendanceRate: numOrNull(raw?.attendanceRate),
  };
  if (raw && typeof raw === "object" && "parentPhone" in raw) {
    item.parentPhone = str(raw.parentPhone) || null;
  }
  return item;
}

const lastAbsentMs = (i: AlertItem) => {
  const t = i.lastAbsentAt ? Date.parse(i.lastAbsentAt) : NaN;
  return Number.isNaN(t) ? 0 : t;
};

/**
 * Same order as the server (it already sorts): "consecutive" first, then the
 * higher absent rate, then the latest absence. Stable: ties keep their order.
 */
export function sortAlerts(items: AlertItem[]): AlertItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const ca = a.item.reasons.includes("consecutive") ? 1 : 0;
      const cb = b.item.reasons.includes("consecutive") ? 1 : 0;
      if (ca !== cb) return cb - ca;
      if (a.item.absentRate !== b.item.absentRate) return b.item.absentRate - a.item.absentRate;
      const la = lastAbsentMs(a.item);
      const lb = lastAbsentMs(b.item);
      if (la !== lb) return lb - la;
      return a.index - b.index;
    })
    .map((x) => x.item);
}

export function normalizeAlerts(data: any): AlertsData {
  const items = sortAlerts((Array.isArray(data?.items) ? data.items : []).filter(Boolean).map(normalizeItem));
  const byClass: ClassCount[] = (Array.isArray(data?.byClass) ? data.byClass : [])
    .filter((c: any) => c && str(c.classId))
    .map((c: any) => ({ classId: str(c.classId), className: str(c.className), count: num(c.count) }))
    .filter((c: ClassCount) => c.count > 0);
  return {
    windowDays: num(data?.windowDays) || 30,
    thresholds: {
      consecutiveAbsences: num(data?.thresholds?.consecutiveAbsences) || 3,
      absentRatePercent: num(data?.thresholds?.absentRatePercent) || 20,
    },
    total: typeof data?.total === "number" && Number.isFinite(data.total) ? data.total : items.length,
    byClass,
    items,
  };
}

export function normalizeSummary(data: any): Map<string, ClassSummary> {
  const map = new Map<string, ClassSummary>();
  for (const raw of Array.isArray(data?.items) ? data.items : []) {
    const classId = str(raw?.classId);
    if (!classId) continue;
    map.set(classId, {
      classId,
      className: str(raw?.className),
      sessions: num(raw?.sessions),
      students: num(raw?.students),
      rate: numOrNull(raw?.rate),
    });
  }
  return map;
}

/** Count of at-risk rows for a class, from byClass (counted before the limit). */
export function countForClass(byClass: ClassCount[], classId: string): number {
  return byClass.find((c) => c.classId === classId)?.count ?? 0;
}

// ---------- Labels ----------

export const UNNAMED_STUDENT = "Học sinh chưa có tên";
export const UNKNOWN_CLASS = "Lớp không còn trong danh sách";
export const MSG_CLASS_NOT_FOUND = "Không tìm thấy lớp hoặc bạn không có quyền xem lớp này.";
export const MSG_TEACHER_NO_PHONE = "Liên hệ trung tâm để gọi phụ huynh";
export const MSG_NO_PHONE = "Chưa có SĐT PH";

/** total counts (student, class) rows: a student at risk in 2 classes is 2 cases. */
export const CASE_NOTE = "Mỗi trường hợp là một học sinh ở một lớp";
export const NO_CASES = "Không có trường hợp cần chú ý";
export const casesText = (n: number) => `${n} trường hợp`;

export const studentLabel =(i: AlertItem) => i.studentName || UNNAMED_STUDENT;
export const classLabel = (name: string) => name || UNKNOWN_CLASS;

/** 18.2 → "18,2"; 25 → "25". */
export const percentText = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

export function reasonChips(i: AlertItem): { key: AlertReason; label: string }[] {
  const chips: { key: AlertReason; label: string }[] = [];
  if (i.reasons.includes("consecutive")) {
    chips.push({ key: "consecutive", label: `Vắng ${i.consecutiveAbsences} buổi liền` });
  }
  if (i.reasons.includes("rate")) {
    chips.push({ key: "rate", label: `Vắng ${percentText(i.absentRate)}%` });
  }
  return chips;
}

/** "Vắng 4/16 buổi · Lần vắng gần nhất 18/12/2026" */
export function detailLine(i: AlertItem): string {
  const parts = [`Vắng ${i.absent}/${i.total} buổi`];
  const last = formatDateVN(i.lastAbsentAt);
  if (last !== DASH) parts.push(`Lần vắng gần nhất ${last}`);
  return parts.join(" · ");
}

/** "Vắng 3 buổi liền hoặc vắng ≥20% trong 30 ngày" */
export const ruleText = (d: AlertsData) =>
  `Vắng ${d.thresholds.consecutiveAbsences} buổi liền hoặc vắng ≥${d.thresholds.absentRatePercent}% trong ${d.windowDays} ngày`;

export function truncationNote(total: number, shown: number, classFiltered: boolean): string | null {
  if (total <= shown) return null;
  const head = `Đang hiện ${shown}/${total} dòng đầu.`;
  return classFiltered ? head : `${head} Chọn từng lớp để xem đủ.`;
}

export type RateBand = "good" | "warn" | "bad" | "none";

/** >= 90 good, 80–89 warn, < 80 bad, null none. */
export function rateBand(rate: number | null | undefined): RateBand {
  if (typeof rate !== "number" || !Number.isFinite(rate)) return "none";
  if (rate >= 90) return "good";
  if (rate >= 80) return "warn";
  return "bad";
}

export const RATE_COLORS: Record<RateBand, string> = {
  good: colors.green,
  warn: colors.amber,
  bad: colors.red,
  none: colors.muted,
};

export const rateText = (rate: number | null | undefined) =>
  typeof rate === "number" && Number.isFinite(rate) ? `${rate}%` : DASH;

// ---------- Calling a parent (admin only) ----------

/** The number to call, or null (teacher: no key; admin: none on file). */
export function phoneOf(i: AlertItem): string | null {
  return i.parentPhone ? i.parentPhone : null;
}

/** "0912345678" → "0912 345 678"; other shapes are left as they are. */
export function formatPhone(phone: string): string {
  const digits = phone.replace(/[\s.-]/g, "");
  if (/^0\d{9}$/.test(digits)) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  return phone.trim();
}

export const telUrl = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

export type PhoneAction = "call" | "noPhone" | "teacher";

export function phoneAction(role: string | undefined, i: AlertItem): PhoneAction {
  if (role !== "admin") return "teacher";
  return phoneOf(i) ? "call" : "noPhone";
}

// ---------- Errors ----------

export type AlertsFailure =
  | { kind: "unavailable" }
  | { kind: "notFound"; message: string }
  | { kind: "error"; message: string; offline: boolean };

/**
 * 404 with no code on a call without classId: older server, hide the feature.
 * 404 on a call with classId: class gone or not taught by this teacher.
 * Anything else: the server's Vietnamese message, or a generic one.
 */
export function alertsFailure(error: any, withClassId: boolean, fallback: string): AlertsFailure {
  const status = error?.response?.status;
  if (status === 404 && !withClassId && !errorCode(error)) return { kind: "unavailable" };
  if (status === 404 && withClassId) return { kind: "notFound", message: MSG_CLASS_NOT_FOUND };
  return { kind: "error", message: friendlyError(error, fallback), offline: !error?.response };
}

// ---------- API ----------

const scope = (p: { branchId?: string | null; classId?: string | null }) => {
  const params: Record<string, string | number> = {};
  if (p.branchId) params.branchId = p.branchId;
  if (p.classId) params.classId = p.classId;
  return params;
};

export async function fetchAlerts(p: { branchId?: string | null; classId?: string | null; limit?: number }): Promise<AlertsData> {
  const res = await api.get("/attendance/alerts", {
    params: { ...scope(p), limit: p.limit ?? LIST_LIMIT },
  });
  return normalizeAlerts(res.data);
}

export async function fetchClassSummary(p: { branchId?: string | null }): Promise<Map<string, ClassSummary>> {
  const res = await api.get("/attendance/class-summary", { params: scope(p) });
  return normalizeSummary(res.data);
}
