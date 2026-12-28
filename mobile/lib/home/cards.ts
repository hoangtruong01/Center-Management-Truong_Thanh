/** What the cards of the home screen list. Times are on the Vietnam clock. */
import type { AssignmentItem } from "@/lib/assignments/api";
import { toDate } from "@/lib/format/date";
import { isOpenFee } from "@/lib/payments/children-summary";
import type { StudentGradeRecord } from "@/lib/services/grading.service";
import { GRADE_CATEGORY_LABELS } from "@/lib/services/grading.service";
import type { ChildPaymentRequests, StudentPaymentRequest } from "@/lib/stores/payment-requests-store";
import type { Tone } from "@/lib/theme/colors";
import { lessonsOn, sessionsOf, type DayLesson, type HomeClass, type LessonSource, type RawSession } from "./day-lessons";
import { childNames, minutesOf, remaining } from "./today";
import { addDays } from "./vn-clock";

const ROWS = 3;

// ---------- Days ----------

export interface Days {
  today: DayLesson[];
  /** Tomorrow and the five days after it. */
  ahead: { day: Date; lessons: DayLesson[] }[];
  /** Lessons not finished yet, today to Sunday. */
  weekLeft: number;
}

export function planDays(now: Date, source: LessonSource): Days {
  const today = lessonsOn(now, source);
  const ahead = [1, 2, 3, 4, 5, 6].map((n) => {
    const day = addDays(now, n);
    return { day, lessons: lessonsOn(day, source) };
  });
  const toSunday = (7 - now.getDay()) % 7;
  const weekLeft = ahead
    .slice(0, toSunday)
    .reduce((sum, d) => sum + remaining(d.lessons, 0).length, remaining(today, minutesOf(now)).length);
  return { today, ahead, weekLeft };
}

/** Every child with their own lessons, out of one list of sessions for all of them. */
export function familyDays<C extends { _id: string; name: string }>(
  now: Date,
  children: C[],
  classesOf: Map<string, HomeClass[]>,
  sessions: RawSession[],
): (Days & { name: string; short: string })[] {
  const names = childNames(children.map((c) => c.name));
  return children.map((child, i) => {
    const classes = classesOf.get(child._id) ?? [];
    // An only child: all of it is theirs, also from a class no longer listed
    const own = children.length > 1 ? sessionsOf(sessions, classes) : sessions;
    return { name: child.name, short: names[i], ...planDays(now, { classes, sessions: own, learner: true }) };
  });
}

// ---------- Homework ----------

/** Not handed in: the overdue ones first, each group from the nearest due date. */
export function openHomework(items: AssignmentItem[], now = new Date()): AssignmentItem[] {
  const gap = (i: AssignmentItem) => i.assignment.dueDate.getTime() - now.getTime();
  return items
    .filter((i) => !i.submission && i.state !== "graded")
    .sort((a, b) => Number(gap(a) >= 0) - Number(gap(b) >= 0) || Math.abs(gap(a)) - Math.abs(gap(b)));
}

// ---------- Fees ----------

export interface FeeRow {
  fee: StudentPaymentRequest;
  /** Given name, only when the parent has several children. */
  child?: string;
  open: boolean;
}

const timeOf = (value: unknown) => toDate(value)?.getTime() ?? 0;

/** Unpaid ones by due date, then the last two paid. */
export function feeRows(children: ChildPaymentRequests[]): { rows: FeeRow[]; hidden: number } {
  const names = childNames(children.map((c) => c.studentName));
  const all = children.flatMap((c, i) =>
    c.requests.map((fee) => ({ fee, open: isOpenFee(fee), ...(children.length > 1 ? { child: names[i] } : {}) })),
  );
  const open = all
    .filter((r) => r.open)
    .sort((a, b) => (timeOf(a.fee.dueDate) || Infinity) - (timeOf(b.fee.dueDate) || Infinity));
  const paid = all.filter((r) => r.fee.status === "paid").sort((a, b) => timeOf(b.fee.paidAt) - timeOf(a.fee.paidAt));
  return { rows: [...open.slice(0, ROWS), ...paid.slice(0, 2)], hidden: Math.max(0, open.length - ROWS) };
}

// ---------- Grades ----------

export const latestGrades = (grades: StudentGradeRecord[]): StudentGradeRecord[] =>
  [...grades].sort((a, b) => timeOf(b.gradedAt) - timeOf(a.gradedAt)).slice(0, ROWS);

export function gradeTitle(g: StudentGradeRecord): string {
  const assignment = g.assignmentId as { title?: string } | string | undefined;
  return (
    g.gradingSheetId?.title ||
    (assignment && typeof assignment === "object" && assignment.title) ||
    GRADE_CATEGORY_LABELS[g.category as keyof typeof GRADE_CATEGORY_LABELS] ||
    "Bài kiểm tra"
  );
}

export function gradeTone({ score, maxScore }: Pick<StudentGradeRecord, "score" | "maxScore">): Tone {
  const part = score / (maxScore || 10);
  return part >= 0.8 ? "green" : part >= 0.5 ? "brand" : "amber";
}

// ---------- To grade ----------

export interface GradingRow {
  id: string;
  title: string;
  classId: string;
  className: string;
  ungraded: number;
  /** null: the server does not say how many were handed in. */
  graded: number | null;
  total: number | null;
}

const countOf = (v: unknown): number | null => (typeof v === "number" && v >= 0 ? v : null);

/** From GET /assignments: assignments with work waiting, the most waiting first. */
export function gradingRows(raw: unknown): GradingRow[] {
  return (Array.isArray(raw) ? (raw as Record<string, unknown>[]) : [])
    .map((a) => {
      const cls = (a.classId && typeof a.classId === "object" ? a.classId : {}) as { _id?: string; name?: string };
      const ungraded = countOf(a.ungradedCount) ?? 0;
      const total = countOf(a.submissionCount);
      return {
        id: String(a._id),
        title: String(a.title || "Bài tập"),
        classId: String(cls._id ?? a.classId ?? ""),
        className: cls.name || "Lớp học",
        ungraded,
        total,
        graded: total === null ? null : Math.max(0, total - ungraded),
      };
    })
    .filter((r) => r.ungraded > 0)
    .sort((a, b) => b.ungraded - a.ungraded);
}

export const gradingText = (r: GradingRow): string =>
  r.total ? `Đã chấm ${r.graded} trên ${r.total} bài` : `Còn ${r.ungraded} bài chưa chấm`;
