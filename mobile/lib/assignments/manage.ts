import api from "@/lib/api";
import { Assignment, AssignmentType, normalizeAssignment } from "./api";

/**
 * Teacher creates, edits and deletes assignments (draft (2), approved).
 * Phase 1: text only, no attachments.
 *
 * Server rules (BE/src/assignments), the app checks the same ones first:
 * - 400 ASSIGNMENT_DUE_IN_PAST: due date in the past (create, or due date changed)
 * - 409 ASSIGNMENT_HAS_SUBMISSIONS: delete / change class once a student submitted
 * - 409 ASSIGNMENT_HAS_GRADES: change max score once a grade exists
 * - 404: no right on the class (or wrong id)
 * The class of an existing assignment is never changed from the app.
 */

export const TITLE_MAX = 200;
export const DESCRIPTION_MAX = 5000;
export const MAX_SCORE_LIMIT = 100;
export const DEFAULT_MAX_SCORE = 10;
export const DEFAULT_DUE_DAYS = 7;
export const DEFAULT_DUE_HOUR_VN = 21;

const VN_OFFSET_MS = 7 * 3600 * 1000;

/** 7 days after `now`, at 21:00 Vietnam time. */
export function defaultDueDate(now = new Date()): Date {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const utcMidnightOfVnDay = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate());
  return new Date(
    utcMidnightOfVnDay + DEFAULT_DUE_DAYS * 86400000 + DEFAULT_DUE_HOUR_VN * 3600000 - VN_OFFSET_MS,
  );
}

export interface TeachableClass {
  _id: string;
  name: string;
}

/** Classes a teacher can give homework to: GET /classes, minus closed classes. */
export function parseTeachableClasses(data: any): TeachableClass[] {
  const raw: any[] = Array.isArray(data) ? data : Array.isArray(data?.classes) ? data.classes : [];
  return raw
    .filter((c) => c && c._id && c.status !== "inactive" && c.status !== "completed")
    .map((c) => ({ _id: String(c._id), name: c.name || "Lớp học" }))
    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

export interface AssignmentDraft {
  type: AssignmentType;
  classId: string;
  title: string;
  description: string;
  dueDate: Date;
  /** As typed: "10", "7,5" */
  maxScore: string;
}

export function emptyDraft(now = new Date(), classId = ""): AssignmentDraft {
  return {
    type: "assignment",
    classId,
    title: "",
    description: "",
    dueDate: defaultDueDate(now),
    maxScore: String(DEFAULT_MAX_SCORE),
  };
}

export function draftFrom(a: Assignment): AssignmentDraft {
  return {
    type: a.type,
    classId: a.classId,
    title: a.title,
    description: a.description ?? "",
    dueDate: a.dueDate,
    maxScore: String(a.maxScore).replace(".", ","),
  };
}

export function parseScore(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

export type DraftErrors = Partial<Record<"classId" | "title" | "dueDate" | "maxScore", string>>;

export const MSG_DUE_IN_PAST = "Hạn nộp phải sau thời điểm hiện tại";

/**
 * Same checks as the server. When editing, a past due date is only refused
 * if the teacher changed it (an overdue assignment can still get a new title).
 */
export function validateDraft(
  draft: AssignmentDraft,
  now = new Date(),
  original?: Assignment,
): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.classId) errors.classId = "Vui lòng chọn lớp";
  const title = draft.title.trim();
  if (!title) errors.title = "Vui lòng nhập tiêu đề";
  else if (title.length > TITLE_MAX) errors.title = `Tiêu đề tối đa ${TITLE_MAX} ký tự`;
  const dueChanged = !original || original.dueDate.getTime() !== draft.dueDate.getTime();
  if (Number.isNaN(draft.dueDate.getTime())) errors.dueDate = "Vui lòng chọn hạn nộp";
  else if (dueChanged && draft.dueDate.getTime() <= now.getTime()) errors.dueDate = MSG_DUE_IN_PAST;
  const score = parseScore(draft.maxScore);
  if (score === null) errors.maxScore = "Vui lòng nhập điểm tối đa";
  else if (score <= 0 || score > MAX_SCORE_LIMIT)
    errors.maxScore = `Điểm tối đa phải lớn hơn 0 và không quá ${MAX_SCORE_LIMIT}`;
  return errors;
}

export const hasErrors = (e: DraftErrors) => Object.keys(e).length > 0;

/** POST body. */
export function createPayload(draft: AssignmentDraft) {
  const body: Record<string, unknown> = {
    title: draft.title.trim(),
    classId: draft.classId,
    type: draft.type,
    dueDate: draft.dueDate.toISOString(),
    maxScore: parseScore(draft.maxScore),
  };
  const description = draft.description.trim();
  if (description) body.description = description;
  return body;
}

/** PATCH body: only what changed, never the class. null when nothing changed. */
export function updatePayload(draft: AssignmentDraft, original: Assignment) {
  const body: Record<string, unknown> = {};
  const title = draft.title.trim();
  if (title !== original.title) body.title = title;
  const description = draft.description.trim();
  if (description !== (original.description ?? "")) body.description = description;
  if (draft.type !== original.type) body.type = draft.type;
  if (draft.dueDate.getTime() !== original.dueDate.getTime())
    body.dueDate = draft.dueDate.toISOString();
  const score = parseScore(draft.maxScore);
  if (score !== null && score !== original.maxScore) body.maxScore = score;
  return Object.keys(body).length > 0 ? body : null;
}

export function isDirty(draft: AssignmentDraft, base: AssignmentDraft): boolean {
  return (
    draft.type !== base.type ||
    draft.classId !== base.classId ||
    draft.title.trim() !== base.title.trim() ||
    draft.description.trim() !== base.description.trim() ||
    draft.dueDate.getTime() !== base.dueDate.getTime() ||
    draft.maxScore.trim() !== base.maxScore.trim()
  );
}

// ---------- Locks (submissions / grades already exist) ----------

export interface WorkCounts {
  submissionCount: number;
  gradedCount: number;
}

/** Counts sent by the server in the detail (submissionCount, gradedCount), if any. */
export function countsFromDetail(raw: any): WorkCounts | null {
  return typeof raw?.submissionCount === "number" && typeof raw?.gradedCount === "number"
    ? { submissionCount: raw.submissionCount, gradedCount: raw.gradedCount }
    : null;
}

export interface Locks {
  /** Counts are known: locks are applied before sending. */
  known: boolean;
  deleteLocked: boolean;
  maxScoreLocked: boolean;
}

export function locksFor(counts: WorkCounts | null): Locks {
  if (!counts) return { known: false, deleteLocked: false, maxScoreLocked: false };
  return {
    known: true,
    deleteLocked: counts.submissionCount > 0,
    maxScoreLocked: counts.gradedCount > 0,
  };
}

export const MSG_DELETE_LOCKED = "Bài đã có học sinh nộp, không xoá được";
export const MSG_CLASS_LOCKED = "Bài đã có học sinh nộp, không đổi lớp được";
export const MSG_MAX_SCORE_LOCKED = "Bài đã có điểm, không đổi được điểm tối đa";
export const MSG_NO_LONGER_TEACHING = "Bạn không còn dạy lớp này";

export type ManageAction = "create" | "update" | "delete";

export interface ManageError {
  message: string;
  /** The assignment or class is gone for this teacher: leave the screen. */
  leave: boolean;
  /** The field the message belongs to, if any. */
  field?: keyof DraftErrors;
}

/** Message for a refused create/update/delete, or null (use friendlyError). */
export function manageErrorMessage(error: any, action: ManageAction): ManageError | null {
  const status = error?.response?.status;
  const code = error?.response?.data?.code;
  if (code === "ASSIGNMENT_DUE_IN_PAST")
    return { message: MSG_DUE_IN_PAST, leave: false, field: "dueDate" };
  if (code === "ASSIGNMENT_HAS_SUBMISSIONS")
    return { message: action === "delete" ? MSG_DELETE_LOCKED : MSG_CLASS_LOCKED, leave: false };
  if (code === "ASSIGNMENT_HAS_GRADES")
    return { message: MSG_MAX_SCORE_LOCKED, leave: false, field: "maxScore" };
  if (status === 404)
    return {
      message: action === "create" ? MSG_NO_LONGER_TEACHING : "Không tìm thấy bài tập, hoặc bạn không còn dạy lớp này",
      leave: true,
    };
  return null;
}

// ---------- One-shot message shown by the list after a save/delete ----------

let flash: string | null = null;
export const setFlash = (message: string) => {
  flash = message;
};
export const takeFlash = (): string | null => {
  const m = flash;
  flash = null;
  return m;
};

// ---------- API ----------

export async function fetchTeachableClasses(): Promise<TeachableClass[]> {
  const res = await api.get("/classes");
  return parseTeachableClasses(res.data);
}

export interface EditableAssignment {
  assignment: Assignment;
  counts: WorkCounts | null;
}

/**
 * Assignment to edit, with its submission and grade counts. Counts come from
 * the detail when the server sends them, otherwise from the submissions list;
 * null when neither is available (the server then answers 409 if needed).
 */
export async function fetchEditableAssignment(id: string): Promise<EditableAssignment> {
  const res = await api.get(`/assignments/${id}`);
  const assignment = normalizeAssignment(res.data);
  let counts = countsFromDetail(res.data);
  if (!counts) {
    try {
      const subs = await api.get(`/submissions/assignment/${id}`);
      if (Array.isArray(subs.data)) {
        counts = {
          submissionCount: subs.data.length,
          gradedCount: subs.data.filter((s: any) => !!s?.graded || typeof s?.score === "number")
            .length,
        };
      }
    } catch {
      counts = null;
    }
  }
  return { assignment, counts };
}

export async function createAssignment(draft: AssignmentDraft): Promise<Assignment> {
  const res = await api.post("/assignments", createPayload(draft));
  return normalizeAssignment(res.data);
}

export async function updateAssignment(
  id: string,
  body: Record<string, unknown>,
): Promise<Assignment> {
  const res = await api.patch(`/assignments/${id}`, body);
  return normalizeAssignment(res.data);
}

export async function deleteAssignment(id: string): Promise<void> {
  await api.delete(`/assignments/${id}`);
}
