/**
 * Điểm trung bình và xếp hạng của một học sinh, lấy từ GET /grades/student/:id/summary (LRN-02).
 * Server làm tròn sẵn, client hiện nguyên số để web và app luôn cùng một điểm.
 */
import { decimal } from "@/lib/decimal";

export interface GradeSummary {
  /** Thang 10; null khi chưa có bài nào được chấm. */
  average10: number | null;
  averagePercent: number | null;
  byClass: ClassGradeSummary[];
}

export interface ClassGradeSummary {
  classId: string;
  average10: number | null;
  /** null khi chưa có điểm hoặc không còn học lớp này. */
  rank: number | null;
  classSize: number | null;
}

export const classSummary = (summary: GradeSummary | null, classId: string | undefined) =>
  summary?.byClass.find((item) => item.classId === classId);

/** "8,3"; chưa có bài nào được chấm thì "Chưa có điểm"; chưa tải được thì "—". */
export function averageText(summary: GradeSummary | null): string {
  return summary ? scoreText(summary.average10) : "—";
}

export function classAverageText(summary: GradeSummary | null, classId: string | undefined): string {
  return summary ? scoreText(classSummary(summary, classId)?.average10 ?? null) : "—";
}

const scoreText = (score: number | null) => (score === null ? "Chưa có điểm" : decimal(score));

/** Hạng cao nhất trong các lớp đang học đã có điểm; chưa có hạng nào thì null. */
export function bestRanking(summary: GradeSummary | null) {
  const ranked = (summary?.byClass ?? []).flatMap(({ rank, classSize }) =>
    rank === null ? [] : [{ rank, classSize: classSize ?? 0 }],
  );
  if (ranked.length === 0) return null;
  const best = ranked.reduce((a, b) => (b.rank < a.rank ? b : a));
  return { bestRank: best.rank, totalStudents: best.classSize, classCount: ranked.length };
}

/**
 * Điểm trung bình của các bài chấm trước `days` ngày, chỉ để so tăng hay giảm: server chưa có số này.
 * Làm tròn giống server (gradeAverage ở BE), để không có bài mới thì chênh lệch đúng bằng 0.
 */
export function averageBefore(
  grades: ReadonlyArray<{ score: number; maxScore: number; gradedAt: string }>,
  days: number,
): number | null {
  const until = new Date();
  until.setDate(until.getDate() - days);
  const older = grades.filter((g) => new Date(g.gradedAt) < until);
  const max = older.reduce((sum, g) => sum + g.maxScore, 0);
  if (max <= 0) return null;
  const score = older.reduce((sum, g) => sum + g.score, 0);
  return Math.round(Number(((score * 100) / max).toFixed(6))) / 10;
}
