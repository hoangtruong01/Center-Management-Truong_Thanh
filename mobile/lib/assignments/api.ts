import api from "@/lib/api";

/**
 * Assignments and submissions (BE/src/assignments, BE/src/submissions).
 *
 * UPLOAD_ENABLED: students attach photos/files (POST /submissions/upload,
 * see ./files.ts).
 * STUDENT_FEEDBACK_ENABLED: the teacher's comment is shown to the student and
 * parent (GET /assignments/my and submissions carry score + feedback).
 * REGRADE_ENABLED: the teacher can change a grade (POST /grades/assignment
 * again replaces it).
 */
export const UPLOAD_ENABLED = true;
export const STUDENT_FEEDBACK_ENABLED = true;
export const REGRADE_ENABLED = true;

export const SUBMISSION_MAX_FILES = 5;
export const SUBMISSION_CONTENT_MAX = 5000;

export type AssignmentType = "assignment" | "test";

export interface Assignment {
  _id: string;
  title: string;
  description?: string;
  classId: string;
  className: string;
  subjectName?: string;
  type: AssignmentType;
  dueDate: Date;
  maxScore: number;
  attachments: string[];
  teacherName?: string;
  /** Who gave the assignment (GET /assignments of a teacher also lists colleagues'). */
  createdById?: string;
}

export interface Submission {
  _id: string;
  assignmentId: string;
  studentId: string;
  studentName?: string;
  submittedAt: Date;
  content?: string;
  fileUrls: string[];
  status: "submitted" | "late";
  graded: boolean;
  grade?: number;
  maxScore?: number;
  /** Teacher's comment (sent with the score). */
  feedback?: string;
  gradedAt?: Date;
  /** Real names of the files, by URL (server `files`). */
  fileNames: Record<string, string>;
  /** File sizes in bytes, by URL, when the server knows them. */
  fileSizes: Record<string, number>;
}

export interface AssignmentGrade {
  studentId: string;
  score: number;
  maxScore?: number;
  feedback?: string;
  gradedAt?: Date;
}

const idOf = (value: any): string =>
  value && typeof value === "object" ? String(value._id ?? "") : String(value ?? "");

export const normalizeAssignment = (a: any): Assignment => ({
  _id: String(a._id),
  title: a.title || "Bài tập",
  description: a.description || undefined,
  classId: idOf(a.classId),
  className: (typeof a.classId === "object" && a.classId?.name) || "Lớp học",
  subjectName: (typeof a.subjectId === "object" && a.subjectId?.name) || undefined,
  type: a.type === "test" ? "test" : "assignment",
  dueDate: new Date(a.dueDate),
  maxScore: Number(a.maxScore) || 0,
  attachments: Array.isArray(a.attachments) ? a.attachments : [],
  teacherName:
    (typeof a.createdBy === "object" && (a.createdBy?.name || a.createdBy?.fullName)) ||
    undefined,
  createdById: a.createdBy ? idOf(a.createdBy) || undefined : undefined,
});

export const normalizeSubmission = (s: any): Submission => {
  const files: string[] =
    Array.isArray(s.fileUrls) && s.fileUrls.length > 0
      ? s.fileUrls
      : s.fileUrl
        ? [s.fileUrl]
        : [];
  const fileNames: Record<string, string> = {};
  const fileSizes: Record<string, number> = {};
  if (Array.isArray(s.files)) {
    s.files.forEach((f: any) => {
      if (!f?.fileUrl) return;
      const url = String(f.fileUrl);
      if (f.fileName) fileNames[url] = String(f.fileName);
      if (typeof f.size === "number" && f.size > 0) fileSizes[url] = f.size;
    });
  }
  // `score` (grades record) is newer than the legacy `grade` on the submission
  const score =
    typeof s.score === "number" ? s.score : typeof s.grade === "number" ? s.grade : undefined;
  return {
    _id: String(s._id),
    assignmentId: idOf(s.assignmentId),
    studentId: idOf(s.studentId),
    studentName:
      (typeof s.studentId === "object" && (s.studentId?.name || s.studentId?.fullName)) ||
      undefined,
    submittedAt: new Date(s.submittedAt),
    content: s.content || undefined,
    fileUrls: files,
    status: s.status === "late" ? "late" : "submitted",
    graded: !!s.graded || typeof s.score === "number",
    grade: score,
    maxScore: typeof s.maxScore === "number" ? s.maxScore : undefined,
    feedback: typeof s.feedback === "string" && s.feedback ? s.feedback : undefined,
    gradedAt: s.gradedAt ? new Date(s.gradedAt) : undefined,
    fileNames,
    fileSizes,
  };
};

// ---------- Status shown on cards ----------

export type AssignmentState =
  | "open"
  | "due_today"
  | "overdue"
  | "submitted"
  | "late"
  | "graded";

export interface AssignmentItem {
  assignment: Assignment;
  submission?: Submission;
  state: AssignmentState;
}

const startOfDay = (d: Date) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export const stateOf = (
  assignment: Assignment,
  submission?: Submission,
  now = new Date(),
): AssignmentState => {
  if (submission?.graded) return "graded";
  if (submission) return submission.status === "late" ? "late" : "submitted";
  if (now.getTime() > assignment.dueDate.getTime()) return "overdue";
  if (startOfDay(now) === startOfDay(assignment.dueDate)) return "due_today";
  return "open";
};

export const daysBetween = (from: Date, to: Date) =>
  Math.round((startOfDay(to) - startOfDay(from)) / 86400000);

export const formatScore = (value: number) =>
  Number.isInteger(value) ? String(value) : String(value).replace(".", ",");

export interface StatePill {
  label: string;
  color: string;
  background: string;
}

export const pillFor = (item: AssignmentItem, now = new Date()): StatePill => {
  const { assignment, submission, state } = item;
  switch (state) {
    case "graded":
      return {
        label: `${formatScore(submission?.grade ?? 0)} / ${formatScore(
          submission?.maxScore ?? assignment.maxScore,
        )}`,
        color: "#047857",
        background: "#D1FAE5",
      };
    case "submitted":
      return { label: "Đã nộp", color: "#047857", background: "#D1FAE5" };
    case "late":
      return { label: "Nộp muộn", color: "#92400E", background: "#FEF3C7" };
    case "overdue": {
      const days = daysBetween(assignment.dueDate, now);
      return {
        label: days >= 1 ? `Quá hạn ${days} ngày` : "Quá hạn",
        color: "#B91C1C",
        background: "#FEE2E2",
      };
    }
    case "due_today":
      return { label: "Hôm nay hết hạn", color: "#92400E", background: "#FEF3C7" };
    default: {
      const days = daysBetween(now, assignment.dueDate);
      return {
        label: days <= 1 ? "Còn 1 ngày" : `Còn ${days} ngày`,
        color: "#1D4ED8",
        background: "#DBEAFE",
      };
    }
  }
};

const WEEKDAYS = ["Chủ nhật", "thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu", "thứ Bảy"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "23:59, thứ Sáu 26/12" */
export const formatDue = (d: Date) =>
  `${pad(d.getHours())}:${pad(d.getMinutes())}, ${WEEKDAYS[d.getDay()]} ${pad(
    d.getDate(),
  )}/${pad(d.getMonth() + 1)}`;

/** "20:15, 25/12" */
export const formatShort = (d: Date) =>
  `${pad(d.getHours())}:${pad(d.getMinutes())}, ${pad(d.getDate())}/${pad(
    d.getMonth() + 1,
  )}`;

export const typeLabel = (t: AssignmentType) => (t === "test" ? "Kiểm tra" : "Bài tập");

export const fileNameOf = (url: string) => {
  try {
    const clean = decodeURIComponent(url.split("?")[0]);
    return clean.substring(clean.lastIndexOf("/") + 1) || "Tệp đính kèm";
  } catch {
    return "Tệp đính kèm";
  }
};

// ---------- Student / parent ----------

export interface StudentAssignments {
  items: AssignmentItem[];
  classes: { _id: string; name: string }[];
  /** Some classes could not be loaded (the rest is still shown). */
  partial: boolean;
}

const STATES: AssignmentState[] = ["open", "due_today", "overdue", "submitted", "late", "graded"];

/** One item of GET /assignments/my (assignment flattened, grade separate). */
export const normalizeMyItem = (raw: any, studentId: string): AssignmentItem => {
  const a = raw?.assignment || {};
  const assignment: Assignment = {
    _id: String(a._id),
    title: a.title || "Bài tập",
    description: a.description || undefined,
    classId: idOf(a.classId),
    className: a.className || "Lớp học",
    subjectName: a.subjectName || undefined,
    type: a.type === "test" ? "test" : "assignment",
    dueDate: new Date(a.dueDate),
    maxScore: Number(a.maxScore) || 0,
    attachments: Array.isArray(a.attachments) ? a.attachments : [],
    teacherName: a.teacherName || undefined,
  };
  const g = raw?.grade;
  const submission = raw?.submission
    ? normalizeSubmission({
        ...raw.submission,
        assignmentId: assignment._id,
        studentId,
        ...(g && typeof g.score === "number"
          ? {
              score: g.score,
              maxScore: g.maxScore,
              feedback: g.feedback,
              gradedAt: g.gradedAt,
            }
          : {}),
      })
    : undefined;
  // The server computes the state in Vietnam time; keep it when it is known
  const state: AssignmentState = STATES.includes(raw?.state)
    ? raw.state
    : stateOf(assignment, submission);
  return { assignment, submission, state };
};

/**
 * Assignments of the student with submission, score and comment, in one call
 * (GET /assignments/my). The student sends no id; the parent sends the
 * selected child's id.
 */
export async function fetchStudentAssignments(
  studentId: string,
  options: { asParent?: boolean } = {},
): Promise<StudentAssignments> {
  const res = await api.get("/assignments/my", {
    params: options.asParent ? { studentId } : undefined,
  });
  const data = res.data || {};
  const resolvedId = String(data.studentId || studentId);
  const items: AssignmentItem[] = (Array.isArray(data.items) ? data.items : []).map(
    (raw: any) => normalizeMyItem(raw, resolvedId),
  );
  const classes = (Array.isArray(data.classes) ? data.classes : []).map((c: any) => ({
    _id: String(c._id),
    name: c.name || "Lớp học",
  }));
  return { items, classes, partial: false };
}

export async function fetchAssignment(id: string): Promise<Assignment> {
  const res = await api.get(`/assignments/${id}`);
  return normalizeAssignment(res.data);
}

/** The student's submission for one assignment, if any. */
export async function fetchOwnSubmission(
  studentId: string,
  assignmentId: string,
): Promise<Submission | undefined> {
  const res = await api.get(`/submissions/student/${studentId}`);
  const list: Submission[] = (Array.isArray(res.data) ? res.data : []).map(
    normalizeSubmission,
  );
  return list.find((s) => s.assignmentId === assignmentId);
}

export async function submitAssignment(input: {
  assignmentId: string;
  content?: string;
  fileUrls?: string[];
}): Promise<Submission> {
  const body: Record<string, unknown> = { assignmentId: input.assignmentId };
  const content = input.content?.trim();
  if (content) body.content = content;
  if (input.fileUrls && input.fileUrls.length > 0) body.fileUrls = input.fileUrls;
  const res = await api.post("/submissions", body);
  return normalizeSubmission(res.data);
}

// ---------- Teacher ----------

export interface TeacherAssignmentRow {
  assignment: Assignment;
  classSize?: number;
  submitted?: number;
  graded?: number;
  late?: number;
}

/** Assignments the teacher created, with submission counts. */
export async function fetchTeacherAssignments(): Promise<TeacherAssignmentRow[]> {
  const [assignmentsRes, classesRes] = await Promise.all([
    api.get("/assignments"),
    api.get("/classes").catch(() => ({ data: [] })),
  ]);
  const assignments: Assignment[] = (
    Array.isArray(assignmentsRes.data) ? assignmentsRes.data : []
  ).map(normalizeAssignment);
  const rawClasses: any[] = Array.isArray(classesRes.data)
    ? classesRes.data
    : (classesRes.data as any)?.classes || [];
  const classSize = new Map(
    rawClasses.map((c) => [
      String(c._id),
      Array.isArray(c.studentIds) ? c.studentIds.length : undefined,
    ]),
  );

  const counts = await Promise.allSettled(
    assignments.map((a) => api.get(`/submissions/assignment/${a._id}`)),
  );
  return assignments.map((assignment, i) => {
    const r = counts[i];
    const row: TeacherAssignmentRow = {
      assignment,
      classSize: classSize.get(assignment.classId),
    };
    if (r.status === "fulfilled" && Array.isArray(r.value.data)) {
      const subs = r.value.data.map(normalizeSubmission);
      row.submitted = subs.length;
      row.graded = subs.filter((s: Submission) => s.graded).length;
      row.late = subs.filter((s: Submission) => s.status === "late").length;
    }
    return row;
  });
}

export interface ClassStudent {
  _id: string;
  name: string;
}

export interface AssignmentSubmissions {
  assignment: Assignment;
  submissions: Submission[];
  /** Students of the class who have not submitted (empty if unknown). */
  notSubmitted: ClassStudent[];
  rosterKnown: boolean;
  grades: Map<string, AssignmentGrade>;
}

export async function fetchAssignmentSubmissions(
  assignmentId: string,
): Promise<AssignmentSubmissions> {
  const assignment = await fetchAssignment(assignmentId);
  const [subsRes, classRes, gradesRes] = await Promise.allSettled([
    api.get(`/submissions/assignment/${assignmentId}`),
    api.get(`/classes/${assignment.classId}`),
    api.get(`/grades/assignment/${assignmentId}`),
  ]);
  if (subsRes.status === "rejected") throw subsRes.reason;

  const submissions: Submission[] = (
    Array.isArray(subsRes.value.data) ? subsRes.value.data : []
  ).map(normalizeSubmission);
  const submittedIds = new Set(submissions.map((s) => s.studentId));

  let roster: ClassStudent[] = [];
  let rosterKnown = false;
  if (classRes.status === "fulfilled") {
    const raw = classRes.value.data?.studentIds;
    if (Array.isArray(raw) && (raw.length === 0 || typeof raw[0] === "object")) {
      roster = raw.map((s: any) => ({
        _id: String(s._id),
        name: s.fullName || s.name || "Học sinh",
      }));
      rosterKnown = true;
    }
  }

  const grades = new Map<string, AssignmentGrade>();
  if (gradesRes.status === "fulfilled" && Array.isArray(gradesRes.value.data)) {
    gradesRes.value.data.forEach((g: any) => {
      grades.set(idOf(g.studentId), {
        studentId: idOf(g.studentId),
        score: Number(g.score),
        maxScore: typeof g.maxScore === "number" ? g.maxScore : undefined,
        feedback: g.feedback || undefined,
        gradedAt: g.gradedAt ? new Date(g.gradedAt) : undefined,
      });
    });
  }

  return {
    assignment,
    submissions,
    notSubmitted: roster.filter((s) => !submittedIds.has(s._id)),
    rosterKnown,
    grades,
  };
}

export interface GradeResult {
  /** true when an existing grade was replaced */
  regraded: boolean;
  previousScore?: number;
}

/**
 * POST /grades/assignment. A submission already graded gets its grade
 * replaced. Feedback: omitted = keep the old comment, "" = remove it; so a
 * regrade always sends it (the teacher may have cleared it on purpose).
 */
export async function gradeSubmission(input: {
  submissionId: string;
  score: number;
  feedback?: string;
  regrade?: boolean;
}): Promise<GradeResult> {
  const body: Record<string, unknown> = {
    submissionId: input.submissionId,
    score: input.score,
  };
  const feedback = input.feedback?.trim() ?? "";
  if (feedback || input.regrade) body.feedback = feedback;
  const res = await api.post("/grades/assignment", body);
  const d = res.data || {};
  return {
    regraded: !!d.regraded,
    previousScore: typeof d.previousScore === "number" ? d.previousScore : undefined,
  };
}

/** Message for a refused grade chosen from the code/status, or null (use friendlyError). */
export function gradeErrorMessage(error: any): string | null {
  const data = error?.response?.data;
  if (data?.code === "SCORE_EXCEEDS_MAX") {
    return typeof data.maxScore === "number"
      ? `Điểm không được lớn hơn ${formatScore(data.maxScore)}.`
      : "Điểm vượt quá điểm tối đa của bài.";
  }
  if (error?.response?.status === 404) {
    return "Không tìm thấy bài nộp, hoặc bạn không dạy lớp của bài này.";
  }
  return null;
}
