import api from "@/lib/api";
import { errorCode, friendlyError } from "@/lib/errors";
import { markScheduleChanged } from "@/lib/schedule/changed";
import { sessionErrorMessage } from "@/lib/schedule/session-errors";

/**
 * Teacher asks for a make-up session (draft (4), approved).
 *
 * The request is a session { type: "makeup" } created by the teacher with
 * POST /sessions: the server keeps it "pending" until an admin approves it
 * (status "approved") or refuses it (status "cancelled" + cancelReason).
 * Students and parents only see it once approved.
 *
 * Server support (BE 0cc56d3):
 * - ORIGINAL_SESSION_ENABLED: POST accepts originalSessionId (same class,
 *   cancelled or past, else 400 SESSION_INVALID_ORIGINAL). Off: the session
 *   being made up is written at the start of the note.
 * - WITHDRAW_ENABLED: the teacher may PATCH status "cancelled" on a pending
 *   request of their own. A lesson already approved whose new time is waiting
 *   goes back to the approved time instead: the answer says "approved".
 * - GET /sessions/my-requests: the teacher's own requests, with createdBy and
 *   cancelledBy as ids (404 on an older server → the teacher's schedule, filtered).
 * - The server tells students and parents once a make-up session is approved.
 */
export const ORIGINAL_SESSION_ENABLED = true;
export const WITHDRAW_ENABLED = true;

export const REASON_MIN = 5;
export const REASON_MAX = 500;
export const DEFAULT_DURATION_MIN = 90;
export const DEFAULT_START = "18:00";
/** How far back a missed session can be picked, and the fallback list range. */
export const LOOKBACK_DAYS = 30;
export const LOOKAHEAD_DAYS = 90;

export type RequestStatus = "pending" | "approved" | "rejected" | "withdrawn" | "cancelled";
export type RequestTab = "pending" | "approved" | "closed";

export interface MakeupRequest {
  _id: string;
  classId: string;
  className: string;
  title?: string;
  startTime: Date;
  endTime: Date;
  room?: string;
  note?: string;
  status: RequestStatus;
  cancelReason?: string;
  originalSessionId?: string;
}

const idOf = (v: any): string =>
  v && typeof v === "object" ? String(v._id ?? "") : v ? String(v) : "";

/**
 * pending → "Chờ duyệt"; approved → "Đã duyệt"; cancelled → refused by the
 * admin before approval ("Không duyệt"), withdrawn by the teacher ("Đã rút"),
 * or off after approval ("Đã huỷ"), also when the teacher withdrew a change of
 * time and the approved time was already over.
 */
export function requestStatusOf(raw: any): RequestStatus {
  const status = String(raw?.status || "").toLowerCase();
  if (status === "approved") return "approved";
  if (status !== "cancelled") return "pending";
  if (raw?.approvedAt) return "cancelled";
  const by = idOf(raw?.cancelledBy);
  return by && by === idOf(raw?.createdBy) ? "withdrawn" : "rejected";
}

export const tabOf = (s: RequestStatus): RequestTab =>
  s === "pending" ? "pending" : s === "approved" ? "approved" : "closed";

export const STATUS_PILL: Record<RequestStatus, { label: string; color: string; background: string }> = {
  pending: { label: "Chờ duyệt", color: "#B45309", background: "#FEF3C7" },
  approved: { label: "Đã duyệt", color: "#047857", background: "#D1FAE5" },
  rejected: { label: "Không duyệt", color: "#B91C1C", background: "#FEE2E2" },
  withdrawn: { label: "Đã rút", color: "#4B5563", background: "#E5E7EB" },
  cancelled: { label: "Đã huỷ", color: "#B91C1C", background: "#FEE2E2" },
};

export function normalizeRequest(raw: any): MakeupRequest {
  const cls = raw?.classId;
  return {
    _id: String(raw?._id),
    classId: idOf(cls),
    className: (cls && typeof cls === "object" && cls.name) || "Lớp học",
    title: raw?.title || undefined,
    startTime: new Date(raw?.startTime),
    endTime: new Date(raw?.endTime),
    room: raw?.room || undefined,
    note: raw?.note || undefined,
    status: requestStatusOf(raw),
    cancelReason: typeof raw?.cancelReason === "string" && raw.cancelReason.trim() ? raw.cancelReason.trim() : undefined,
    originalSessionId: idOf(raw?.originalSessionId) || undefined,
  };
}

/** Make-up requests created by `userId`, newest first. */
export function pickMyRequests(list: any[], userId: string): MakeupRequest[] {
  return (Array.isArray(list) ? list : [])
    .filter((s) => s && s.type === "makeup" && (!s.createdBy || idOf(s.createdBy) === String(userId)))
    .map(normalizeRequest)
    .sort((a, b) => b.startTime.getTime() - a.startTime.getTime());
}

// ---------- Time helpers (device time; the centre and its teachers are in Vietnam) ----------

const pad = (n: number) => String(n).padStart(2, "0");
const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

export const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** "T7 27/12" */
export const dayLabel = (d: Date) => `${WEEKDAY[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
/** "T7 27/12 · 18:00–19:30" */
export const slotLabel = (start: Date, end: Date) => `${dayLabel(start)} · ${hhmm(start)}–${hhmm(end)}`;

export const toMinutes = (t: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
};
export const fromMinutes = (m: number) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;

/** The day of `date` at "HH:mm". */
export function at(date: Date, time: string): Date {
  const m = toMinutes(time) ?? 0;
  const d = new Date(date);
  d.setHours(Math.floor(m / 60), m % 60, 0, 0);
  return d;
}

// ---------- Classes ----------

export interface TeachingClass {
  _id: string;
  name: string;
  schedule: { dayOfWeek: number; startTime: string; endTime: string }[];
}

export function parseTeachingClasses(data: any): TeachingClass[] {
  const raw: any[] = Array.isArray(data) ? data : Array.isArray(data?.classes) ? data.classes : [];
  return raw
    .filter((c) => c && c._id && c.status !== "inactive" && c.status !== "completed")
    .map((c) => ({
      _id: String(c._id),
      name: c.name || "Lớp học",
      schedule: Array.isArray(c.schedule)
        ? c.schedule.filter((s: any) => toMinutes(String(s?.startTime ?? "")) !== null && toMinutes(String(s?.endTime ?? "")) !== null)
        : [],
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

/** Start/end of a usual lesson of the class on that weekday (or its first lesson), else 18:00 + 90'. */
export function usualSlot(cls: TeachingClass | undefined, day: Date): { start: string; end: string } {
  const entry = cls?.schedule.find((s) => s.dayOfWeek === day.getDay()) ?? cls?.schedule[0];
  if (entry) {
    const s = toMinutes(entry.startTime)!;
    const e = toMinutes(entry.endTime)!;
    if (e > s) return { start: entry.startTime, end: entry.endTime };
  }
  const s = toMinutes(DEFAULT_START)!;
  return { start: DEFAULT_START, end: fromMinutes(s + DEFAULT_DURATION_MIN) };
}

// ---------- Draft ----------

export interface MakeupDraft {
  classId: string;
  /** Any time on the chosen day. */
  date: Date;
  start: string;
  end: string;
  room: string;
  reason: string;
  /** The missed session this one makes up for, if picked. */
  originalSessionId: string;
  /** Label of that session, written in the note while BE does not take the id. */
  originalLabel: string;
}

export function tomorrow(now = new Date()): Date {
  const d = new Date(now);
  d.setDate(d.getDate() + 1);
  d.setHours(12, 0, 0, 0);
  return d;
}

export function emptyDraft(cls: TeachingClass | undefined, now = new Date(), day?: Date): MakeupDraft {
  const date = day && day.getTime() > now.getTime() ? day : tomorrow(now);
  const slot = usualSlot(cls, date);
  return {
    classId: cls?._id ?? "",
    date,
    start: slot.start,
    end: slot.end,
    room: "",
    reason: "",
    originalSessionId: "",
    originalLabel: "",
  };
}

const ORIGINAL_PREFIX = /^Bù cho buổi [^.]*\.\s*/;

/** Reason without the "Bù cho buổi …." prefix the app adds while BE has no originalSessionId. */
export const reasonOf = (note?: string) => (note || "").replace(ORIGINAL_PREFIX, "");

/** Draft to change the time of a pending request (class and missed session stay). */
export function draftFromRequest(r: MakeupRequest): MakeupDraft {
  return {
    classId: r.classId,
    date: new Date(r.startTime),
    start: hhmm(r.startTime),
    end: hhmm(r.endTime),
    room: r.room ?? "",
    reason: r.note ?? "",
    originalSessionId: r.originalSessionId ?? "",
    originalLabel: "",
  };
}

/** Draft to send a refused request again: same class, room and reason, new time to pick. */
export function resendDraft(r: MakeupRequest, cls: TeachingClass | undefined, now = new Date()): MakeupDraft {
  return {
    ...emptyDraft(cls, now),
    classId: r.classId,
    room: r.room ?? "",
    reason: reasonOf(r.note),
  };
}

export type DraftErrors = Partial<Record<"classId" | "time" | "reason", string>>;

export function validateDraft(d: MakeupDraft, now = new Date()): DraftErrors {
  const errors: DraftErrors = {};
  if (!d.classId) errors.classId = "Vui lòng chọn lớp";
  const s = toMinutes(d.start);
  const e = toMinutes(d.end);
  if (s === null || e === null) errors.time = "Vui lòng chọn giờ học";
  else if (e <= s) errors.time = "Giờ kết thúc phải sau giờ bắt đầu";
  else if (at(d.date, d.start).getTime() <= now.getTime()) errors.time = "Không chọn thời điểm đã qua";
  const reason = d.reason.trim();
  if (reason.length < REASON_MIN) errors.reason = `Vui lòng nhập lý do (tối thiểu ${REASON_MIN} ký tự)`;
  else if (reason.length > REASON_MAX) errors.reason = `Lý do tối đa ${REASON_MAX} ký tự`;
  return errors;
}

export const hasErrors = (e: DraftErrors) => Object.keys(e).length > 0;

export function isDirty(d: MakeupDraft, base: MakeupDraft): boolean {
  return (
    d.classId !== base.classId ||
    d.date.toDateString() !== base.date.toDateString() ||
    d.start !== base.start ||
    d.end !== base.end ||
    d.room.trim() !== base.room.trim() ||
    d.reason.trim() !== base.reason.trim() ||
    d.originalSessionId !== base.originalSessionId
  );
}

/** Note sent to the server: the missed session first while BE has no originalSessionId. */
export function noteOf(d: MakeupDraft, originalEnabled = ORIGINAL_SESSION_ENABLED): string {
  const reason = d.reason.trim();
  if (!originalEnabled && d.originalSessionId && d.originalLabel) {
    return `Bù cho buổi ${d.originalLabel}. ${reason}`;
  }
  return reason;
}

export function createPayload(d: MakeupDraft, className: string, originalEnabled = ORIGINAL_SESSION_ENABLED) {
  const body: Record<string, unknown> = {
    classId: d.classId,
    type: "makeup",
    title: `Học bù · ${className}`,
    startTime: at(d.date, d.start).toISOString(),
    endTime: at(d.date, d.end).toISOString(),
    note: noteOf(d, originalEnabled),
  };
  const room = d.room.trim();
  if (room) body.room = room;
  if (originalEnabled && d.originalSessionId) body.originalSessionId = d.originalSessionId;
  return body;
}

/** PATCH body to change a pending request: only what changed. null when nothing changed. */
export function updatePayload(d: MakeupDraft, r: MakeupRequest) {
  const body: Record<string, unknown> = {};
  const start = at(d.date, d.start);
  const end = at(d.date, d.end);
  if (start.getTime() !== r.startTime.getTime()) body.startTime = start.toISOString();
  if (end.getTime() !== r.endTime.getTime()) body.endTime = end.toISOString();
  const room = d.room.trim();
  if (room !== (r.room ?? "")) body.room = room;
  const note = d.reason.trim();
  if (note !== (r.note ?? "")) body.note = note;
  return Object.keys(body).length > 0 ? body : null;
}

// ---------- Missed sessions that can be made up ----------

export interface MissedSession {
  _id: string;
  label: string;
  cancelled: boolean;
}

/**
 * Sessions of the class in the last 30 days that were cancelled or are over,
 * newest first. Not the old slot of a moved lesson: that one is taught at its
 * new time (the server clears `movedToSessionId` when it no longer is).
 */
export function missedSessions(list: any[], now = new Date(), excludeId?: string): MissedSession[] {
  const from = now.getTime() - LOOKBACK_DAYS * 86400000;
  return (Array.isArray(list) ? list : [])
    .filter((s) => s && s._id && String(s._id) !== excludeId && s.type !== "makeup" && !s.movedToSessionId)
    .map((s) => ({ s, start: new Date(s.startTime), end: new Date(s.endTime) }))
    .filter(({ s, start }) => {
      const t = start.getTime();
      if (Number.isNaN(t) || t < from) return false;
      const cancelled = String(s.status || "").toLowerCase() === "cancelled";
      return cancelled || t < now.getTime();
    })
    .sort((a, b) => b.start.getTime() - a.start.getTime())
    .slice(0, 20)
    .map(({ s, start }) => {
      const cancelled = String(s.status || "").toLowerCase() === "cancelled";
      return {
        _id: String(s._id),
        label: `${dayLabel(start)} ${hhmm(start)}`,
        cancelled,
      };
    });
}

// ---------- Conflicts with the teacher's own lessons ----------

export interface Conflict {
  className: string;
  start: Date;
  end: Date;
}

export function parseConflicts(data: any): Conflict[] {
  const list: any[] = Array.isArray(data?.conflicts) ? data.conflicts : [];
  return list.map((c) => ({
    className: (c?.classId && typeof c.classId === "object" && c.classId.name) || c?.title || "Buổi học khác",
    start: new Date(c?.startTime),
    end: new Date(c?.endTime),
  }));
}

export const conflictText = (list: Conflict[]) =>
  `Trùng lịch dạy của bạn: ${list
    .slice(0, 2)
    .map((c) => `${c.className} ${hhmm(c.start)}–${hhmm(c.end)}`)
    .join(", ")}${list.length > 2 ? ` và ${list.length - 2} buổi khác` : ""}`;

// ---------- Students of the class busy in another class (warning only, BE 1261f19) ----------

/** studentConflicts.total counts students, not sessions. Teachers get names only (no `sessions` key). */
export interface StudentConflicts {
  total: number;
  names: string[];
}

export const STUDENT_NAMES_MAX = 5;
export const STUDENT_CONFLICT_NOTE = "Bạn vẫn gửi yêu cầu được; trung tâm sẽ xem khi duyệt.";

/** null when the response has no studentConflicts (older server, or no classId sent). */
export function parseStudentConflicts(data: any): StudentConflicts | null {
  const sc = data?.studentConflicts;
  if (!sc || typeof sc !== "object") return null;
  const items: any[] = Array.isArray(sc.items) ? sc.items : [];
  const names = items
    .map((i) => (typeof i?.studentName === "string" ? i.studentName.trim() : ""))
    .filter(Boolean);
  const total = typeof sc.total === "number" && Number.isFinite(sc.total) ? sc.total : items.length;
  return { total, names };
}

/**
 * "6 học sinh có lịch học lớp khác vào giờ này: A, B, C, D, E và 1 học sinh khác."
 * null when nobody clashes.
 */
export function studentConflictText(sc: StudentConflicts | null): string | null {
  if (!sc || sc.total <= 0) return null;
  const head = `${sc.total} học sinh có lịch học lớp khác vào giờ này`;
  const shown = sc.names.slice(0, STUDENT_NAMES_MAX);
  if (shown.length === 0) return `${head}.`;
  const rest = sc.total - shown.length;
  return `${head}: ${shown.join(", ")}${rest > 0 ? ` và ${rest} học sinh khác` : ""}.`;
}

export interface ConflictCheck {
  /** The teacher's own lessons at that time: blocks sending. */
  teacher: Conflict[];
  /** Students of the class busy elsewhere: warning only, never blocks. */
  students: StudentConflicts | null;
}

/**
 * POST /sessions/check-conflict with the class, so the server also checks its
 * students. An older server answers 400 to `classId` (forbidNonWhitelisted)
 * and a class out of scope answers 404 for the whole request: in both cases
 * ask once more without classId and keep only the teacher part.
 */
export async function checkConflicts(d: MakeupDraft, excludeSessionId?: string): Promise<ConflictCheck> {
  const body: Record<string, unknown> = {
    startTime: at(d.date, d.start).toISOString(),
    endTime: at(d.date, d.end).toISOString(),
  };
  if (excludeSessionId) body.excludeSessionId = excludeSessionId;
  if (d.classId) {
    try {
      const res = await api.post("/sessions/check-conflict", { ...body, classId: d.classId });
      return { teacher: parseConflicts(res.data), students: parseStudentConflicts(res.data) };
    } catch (e: any) {
      const status = e?.response?.status;
      if (status !== 400 && status !== 404) throw e;
    }
  }
  const res = await api.post("/sessions/check-conflict", body);
  return { teacher: parseConflicts(res.data), students: null };
}

// ---------- Errors ----------

export const MSG_SLOT_TAKEN = "Lớp đã có buổi học vào giờ này";
export const MSG_INVALID_ORIGINAL = "Buổi được bù không hợp lệ: phải cùng lớp, đã huỷ hoặc đã qua.";

export interface RequestError {
  message: string;
  /** The class or request is gone for this teacher: leave the screen. */
  leave: boolean;
  field?: keyof DraftErrors | "original";
}

export function requestErrorMessage(error: any, fallback: string): RequestError {
  const status = error?.response?.status;
  const code = errorCode(error);
  if (code === "SESSION_INVALID_ORIGINAL") return { message: MSG_INVALID_ORIGINAL, leave: false, field: "original" };
  if (code === "SESSION_IN_PAST" || code === "SESSION_INVALID_RANGE" || code === "TEACHER_CONFLICT")
    return { message: sessionErrorMessage(error, fallback), leave: false, field: "time" };
  if (code === "RECORD_ARCHIVED" || code === "SESSION_OLD_SLOT_RESTORED")
    return { message: friendlyError(error, fallback), leave: false };
  if (status === 409) return { message: MSG_SLOT_TAKEN, leave: false, field: "time" };
  if (status === 404) return { message: "Bạn không còn dạy lớp này, hoặc yêu cầu không còn.", leave: true };
  if (status === 403 && code === "SESSION_FIELD_ADMIN_ONLY")
    return { message: "Trung tâm vừa xử lý yêu cầu này nên không rút được nữa.", leave: false };
  if (!error?.response) return { message: fallback, leave: false };
  return { message: friendlyError(error, fallback), leave: false };
}

// ---------- API ----------

export async function fetchTeachingClasses(): Promise<TeachingClass[]> {
  const res = await api.get("/classes");
  return parseTeachingClasses(res.data);
}

export async function fetchMissedSessions(classId: string, excludeId?: string): Promise<MissedSession[]> {
  const res = await api.get("/sessions", { params: { classId } });
  return missedSessions(res.data, new Date(), excludeId);
}

/** GET /sessions/my-requests when the server has it, else the teacher's schedule filtered. */
export async function fetchMyRequests(userId: string, now = new Date()): Promise<MakeupRequest[]> {
  try {
    const res = await api.get("/sessions/my-requests");
    return pickMyRequests(res.data, userId);
  } catch (e: any) {
    if (e?.response?.status !== 404) throw e;
  }
  const res = await api.get("/sessions/schedule", {
    params: {
      teacherId: userId,
      startDate: new Date(now.getTime() - LOOKBACK_DAYS * 86400000).toISOString(),
      endDate: new Date(now.getTime() + LOOKAHEAD_DAYS * 86400000).toISOString(),
    },
  });
  return pickMyRequests(res.data, userId);
}

/** The request with `id` in a my-requests list, if it is there. */
export function findInMyRequests(list: any, id: string): MakeupRequest | null {
  const raw = (Array.isArray(list) ? list : []).find((s) => s && String(s._id) === String(id));
  return raw ? normalizeRequest(raw) : null;
}

/**
 * GET /sessions/:id leaves out createdBy and cancelledBy, so a request the
 * teacher withdrew would read as refused. Look it up in my-requests first;
 * fall back to /sessions/:id (older server, or past the newest 100).
 */
export async function fetchRequest(id: string): Promise<MakeupRequest> {
  try {
    const res = await api.get("/sessions/my-requests");
    const found = findInMyRequests(res.data, id);
    if (found) return found;
  } catch (e: any) {
    if (e?.response?.status !== 404) throw e;
  }
  const res = await api.get(`/sessions/${id}`);
  return normalizeRequest(res.data);
}

export async function createRequest(body: Record<string, unknown>): Promise<MakeupRequest> {
  const res = await api.post("/sessions", body);
  markScheduleChanged();
  return normalizeRequest(res.data);
}

export async function updateRequest(id: string, body: Record<string, unknown>): Promise<MakeupRequest> {
  const res = await api.patch(`/sessions/${id}`, body);
  markScheduleChanged();
  return normalizeRequest(res.data);
}

/** The lesson as the server left it: not always cancelled (see WITHDRAW_ENABLED above). */
export async function withdrawRequest(id: string): Promise<MakeupRequest> {
  const res = await api.patch(`/sessions/${id}`, { status: "cancelled" });
  markScheduleChanged();
  return normalizeRequest(res.data);
}

/**
 * What to tell the teacher when the withdrawn request was a change of time of
 * an approved lesson. null: a make-up request that never was approved.
 */
export function withdrawnMoveText(r: MakeupRequest): string | null {
  const slot = slotLabel(r.startTime, r.endTime);
  if (r.status === "approved") return `Buổi học vẫn diễn ra theo giờ đã duyệt: ${slot}.`;
  if (r.status === "cancelled") return `Buổi ${slot} đã nghỉ, không học lại theo giờ cũ được.`;
  return null;
}

// ---------- One-shot message for the list ----------

let flash: string | null = null;
export const setFlash = (m: string) => {
  flash = m;
};
export const takeFlash = () => {
  const m = flash;
  flash = null;
  return m;
};
