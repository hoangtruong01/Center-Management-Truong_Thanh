import api from "@/lib/api";

/**
 * Assignments and submissions (BE/src/assignments, BE/src/submissions).
 *
 * Waiting on the backend (keep false until it ships):
 * - UPLOAD_ENABLED: an endpoint where students upload photos/files and get
 *   back the URLs to send in `fileUrls`.
 * - STUDENT_FEEDBACK_ENABLED: the teacher's comment readable by the student
 *   and parent (today it only lives in the grades collection).
 * - REGRADE_ENABLED: changing a grade (today a second grade is refused).
 */
export const UPLOAD_ENABLED = false;
export const STUDENT_FEEDBACK_ENABLED = false;
export const REGRADE_ENABLED = false;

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
});

export const normalizeSubmission = (s: any): Submission => {
  const files: string[] =
    Array.isArray(s.fileUrls) && s.fileUrls.length > 0
      ? s.fileUrls
      : s.fileUrl
        ? [s.fileUrl]
        : [];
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
    graded: !!s.graded,
    grade: typeof s.grade === "number" ? s.grade : undefined,
    maxScore: typeof s.maxScore === "number" ? s.maxScore : undefined,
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

/**
 * Assignments of every class the student is in, with the student's own
 * submission. Used by the student (own id) and the parent (child's id).
 */
export async function fetchStudentAssignments(
  studentId: string,
): Promise<StudentAssignments> {
  const [classesRes, submissionsRes] = await Promise.all([
    api.get("/classes", { params: { studentId } }),
    api.get(`/submissions/student/${studentId}`),
  ]);
  const rawClasses: any[] = Array.isArray(classesRes.data)
    ? classesRes.data
    : classesRes.data?.classes || [];
  const classes = rawClasses.map((c) => ({
    _id: String(c._id),
    name: c.name || "Lớp học",
  }));

  const perClass = await Promise.allSettled(
    classes.map((c) => api.get(`/assignments/class/${c._id}`)),
  );
  const assignments: Assignment[] = [];
  let partial = false;
  perClass.forEach((r) => {
    if (r.status === "fulfilled" && Array.isArray(r.value.data)) {
      r.value.data.forEach((a: any) => assignments.push(normalizeAssignment(a)));
    } else {
      partial = true;
    }
  });

  const submissions: Submission[] = (
    Array.isArray(submissionsRes.data) ? submissionsRes.data : []
  ).map(normalizeSubmission);
  const byAssignment = new Map(submissions.map((s) => [s.assignmentId, s]));

  const now = new Date();
  const items = assignments.map((assignment) => {
    const submission = byAssignment.get(assignment._id);
    return { assignment, submission, state: stateOf(assignment, submission, now) };
  });
  return { items, classes, partial };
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

export async function gradeSubmission(input: {
  submissionId: string;
  score: number;
  feedback?: string;
}) {
  const body: Record<string, unknown> = {
    submissionId: input.submissionId,
    score: input.score,
  };
  const feedback = input.feedback?.trim();
  if (feedback) body.feedback = feedback;
  const res = await api.post("/grades/assignment", body);
  return res.data;
}
