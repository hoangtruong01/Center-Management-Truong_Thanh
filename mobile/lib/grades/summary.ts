import api from "@/lib/api";
import { decimalText } from "@/lib/format/numbers";
import {
  gradingService,
  type StudentGradeRecord,
  type StudentRankInfo,
} from "@/lib/services/grading.service";

/**
 * Average and rank of a student (LRN-02): GET /grades/student/:id/summary.
 *
 * - The server rounds once; the app shows its number as it is.
 * - `average10` null = nothing graded yet ("Chưa có điểm"); 0 is a real score.
 * - `rank` null: no grade in that class, or the student has left it. The order
 *   of `byClass` means nothing: look a class up by `classId`.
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

// ---------- Older server without /summary ----------
// TODO(remove after LRN-02.BE is on production): averageOf, legacySummary, fetchRanks.

const averageOf = (grades: StudentGradeRecord[]): number | null => {
  const max = grades.reduce((sum, g) => sum + g.maxScore, 0);
  if (!(max > 0)) return null;
  const score = grades.reduce((sum, g) => sum + g.score, 0);
  return parseFloat(((score / max) * 10).toFixed(1));
};

export function legacySummary(
  grades: StudentGradeRecord[],
  ranks: Record<string, StudentRankInfo>,
): GradeSummary {
  return {
    average10: averageOf(grades),
    byClass: [...new Set(grades.map(classIdOf))].map((classId) => ({
      classId,
      average10: averageOf(grades.filter((g) => classIdOf(g) === classId)),
      rank: ranks[classId]?.rank ?? null,
      classSize: ranks[classId]?.totalStudents || null,
    })),
  };
}

async function fetchRanks(studentId: string, grades: StudentGradeRecord[]) {
  const ranks: Record<string, StudentRankInfo> = {};
  for (const id of new Set(grades.map((g) => g.classId?._id).filter(Boolean))) {
    try {
      ranks[id] = await gradingService.getStudentRankInClass(studentId, id);
    } catch {
      // This class is shown without a rank
    }
  }
  return ranks;
}

// ---------- Loading ----------

const isMissing = (error: unknown) =>
  (error as { response?: { status?: number } } | undefined)?.response?.status === 404;

/** null: this server does not have the API yet. */
export async function fetchSummary(studentId: string): Promise<GradeSummary | null> {
  try {
    const { data } = await api.get(`/grades/student/${studentId}/summary`);
    return parseSummary(data);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

export interface StudentGrades {
  grades: StudentGradeRecord[];
  /** null: could not be loaded (the averages are then shown as "—"). */
  summary: GradeSummary | null;
}

/** Grades and their summary; throws only when the grades cannot be loaded. */
export async function loadStudentGrades(
  studentId: string,
  { ranks = false }: { ranks?: boolean } = {},
): Promise<StudentGrades> {
  const summaryRequest = fetchSummary(studentId).then(
    (summary) => ({ ok: true, summary }),
    () => ({ ok: false, summary: null }),
  );
  const grades = await gradingService.getMyGrades(studentId);
  const { ok, summary } = await summaryRequest;
  if (!ok || summary) return { grades, summary };
  return { grades, summary: legacySummary(grades, ranks ? await fetchRanks(studentId, grades) : {}) };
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

/** "8,0/10", or the text alone when there is no number. */
export const averageOutOf10 = (average: number | null | undefined) =>
  typeof average === "number" ? `${averageText(average)}/10` : averageText(average);

export const averageBarWidth = (average: number | null | undefined): `${number}%` =>
  `${Math.min(100, Math.max(0, (average ?? 0) * 10))}%`;
