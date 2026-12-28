import api from "@/lib/api";
import { decimalText } from "@/lib/format/numbers";
import { gradingService, type StudentGradeRecord } from "@/lib/services/grading.service";

/**
 * Average and rank of a student (LRN-02): GET /grades/student/:id/summary.
 *
 * - The server rounds once; the app shows its number as it is.
 * - `average10` null = nothing graded yet ("Chưa có điểm"); 0 is a real score.
 * - `rank` null: no grade in that class, or the student has left it. The order
 *   of `byClass` means nothing: look a class up by `classId`.
 * - The app never works an average out itself: no answer → "—".
 */
export interface ClassGradeSummary {
  classId: string;
  average10: number | null;
  rank: number | null;
  classSize: number | null;
}

export interface GradeSummary {
  average10: number | null;
  byClass: ClassGradeSummary[];
}

export const NO_GRADE = "Chưa có điểm";
const UNKNOWN = "—";

const numberOrNull = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

export function parseSummary(data: unknown): GradeSummary {
  const d = data as { average10?: unknown; byClass?: unknown } | null | undefined;
  if (!d || !Array.isArray(d.byClass)) throw new Error("unexpected grade summary");
  return {
    average10: numberOrNull(d.average10),
    byClass: (d.byClass as Record<string, unknown>[]).map((c) => ({
      classId: String(c.classId),
      average10: numberOrNull(c.average10),
      rank: numberOrNull(c.rank),
      classSize: numberOrNull(c.classSize),
    })),
  };
}

const classIdOf = (g: StudentGradeRecord) => g.classId?._id || "unknown";

// ---------- Loading ----------

async function fetchSummary(studentId: string): Promise<GradeSummary> {
  const { data } = await api.get(`/grades/student/${studentId}/summary`);
  return parseSummary(data);
}

export interface StudentGrades {
  grades: StudentGradeRecord[];
  /** null: could not be loaded (the averages are then shown as "—"). */
  summary: GradeSummary | null;
}

/** Grades and their summary; throws only when the grades cannot be loaded. */
export async function loadStudentGrades(studentId: string): Promise<StudentGrades> {
  const summaryRequest = fetchSummary(studentId).catch(() => null);
  const grades = await gradingService.getMyGrades(studentId);
  return { grades, summary: await summaryRequest };
}

// ---------- What the screens show ----------

export interface ClassAverage {
  classId: string;
  name: string;
  /** Number of graded items. */
  count: number;
  /** null: nothing graded; undefined: not known. */
  average: number | null | undefined;
  rank: number | null;
  classSize: number | null;
}

/** One row per class that has grades, in the order of the grades. */
export function classAverages({ grades, summary }: StudentGrades): ClassAverage[] {
  const byId = new Map(summary?.byClass.map((c) => [c.classId, c]));
  return [...new Set(grades.map(classIdOf))].map((classId) => {
    const own = grades.filter((g) => classIdOf(g) === classId);
    const info = byId.get(classId);
    return {
      classId,
      name: own[0].classId?.name || "Lớp học",
      count: own.length,
      average: info?.average10,
      rank: info?.rank ?? null,
      classSize: info?.classSize ?? null,
    };
  });
}

/** Best rank among the classes, or null when the student has none. */
export function bestRank(summary: GradeSummary | null): ClassGradeSummary | null {
  return (summary?.byClass ?? []).reduce<ClassGradeSummary | null>(
    (best, c) => (c.rank !== null && (best?.rank == null || c.rank < best.rank) ? c : best),
    null,
  );
}

export const rankText = (c: Pick<ClassGradeSummary, "rank" | "classSize">) =>
  c.classSize ? `#${c.rank}/${c.classSize}` : `#${c.rank}`;

/** "8,0", "5,7": the server's number, never rounded again. null → "Chưa có điểm", undefined → "—". */
export function averageText(average: number | null | undefined): string {
  if (average === null) return NO_GRADE;
  if (average === undefined) return UNKNOWN;
  return decimalText(average, Number.isInteger(average) ? 1 : undefined);
}

/** One score: "8,5", or "18/20" when it is not out of 10 like the averages. */
export const scoreText = ({ score, maxScore }: Pick<StudentGradeRecord, "score" | "maxScore">): string =>
  maxScore > 0 && maxScore !== 10 ? `${decimalText(score)}/${decimalText(maxScore)}` : decimalText(score);

/** "8,0/10", or the text alone when there is no number. */
export const averageOutOf10 = (average: number | null | undefined) =>
  typeof average === "number" ? `${averageText(average)}/10` : averageText(average);

export const averageBarWidth = (average: number | null | undefined): `${number}%` =>
  `${Math.min(100, Math.max(0, (average ?? 0) * 10))}%`;
