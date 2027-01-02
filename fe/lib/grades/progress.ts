import { decimal } from "@/lib/decimal";
import { classSummary, type GradeSummary } from "@/lib/grades/grade-summary";
import type { StudentGradeRecord } from "@/lib/services/student-grading.service";

export interface GradePoint {
  id: string;
  title: string;
  className: string;
  /** Thang 10. */
  score: number;
  date: string;
}

export interface SubjectProgress {
  key: string;
  name: string;
  rank: number | null;
  classSize: number;
  points: GradePoint[];
}

const score10 = (grade: StudentGradeRecord) =>
  grade.maxScore > 0 ? Number(((grade.score / grade.maxScore) * 10).toFixed(1)) : 0;

/** "8,5"; bài không chấm theo thang 10 thì ghi cả thang: "18/20". */
export const scoreText = ({ score, maxScore }: Pick<StudentGradeRecord, "score" | "maxScore">) =>
  maxScore > 0 && maxScore !== 10 ? `${decimal(score)}/${decimal(maxScore)}` : decimal(score);

/** Mỗi bài đã chấm là một điểm trên biểu đồ, bài cũ trước. */
export function gradePoints(grades: StudentGradeRecord[]): GradePoint[] {
  return [...grades]
    .sort((a, b) => new Date(a.gradedAt).getTime() - new Date(b.gradedAt).getTime())
    .map((grade, index) => ({
      id: grade._id,
      title: grade.gradingSheetId?.title || grade.assignmentId?.title || `Bài ${index + 1}`,
      className: grade.classId?.name || "Lớp học",
      score: score10(grade),
      date: new Date(grade.gradedAt).toLocaleDateString("vi-VN"),
    }));
}

/** Gom bài đã chấm theo lớp, kèm hạng trong lớp do server tính. */
export function gradesBySubject(
  grades: StudentGradeRecord[],
  summary: GradeSummary | null,
): SubjectProgress[] {
  const groups = new Map<string, StudentGradeRecord[]>();
  grades.forEach((grade) => {
    const key = grade.classId?._id || "unknown";
    groups.set(key, [...(groups.get(key) ?? []), grade]);
  });
  return [...groups].map(([key, list]) => {
    const own = classSummary(summary, key);
    return {
      key,
      name: list[0].classId?.name || "Lớp học",
      rank: own?.rank ?? null,
      classSize: own?.classSize ?? 0,
      points: gradePoints(list),
    };
  });
}

/** Xếp loại theo thang 10. */
export function gradeLevel(score: number) {
  if (score >= 8) return { label: "Tốt", tone: "green" } as const;
  if (score >= 6.5) return { label: "Khá", tone: "blue" } as const;
  if (score >= 5) return { label: "Trung bình", tone: "amber" } as const;
  return { label: "Yếu", tone: "red" } as const;
}

/** "Tăng 0,4 so với 7 ngày trước"; chưa đủ số để so thì null. */
export function changeText(now: number | null, before: number | null): string | null {
  if (now === null || before === null) return null;
  const change = Number((now - before).toFixed(1));
  if (change === 0) return "Bằng 7 ngày trước";
  return `${change > 0 ? "Tăng" : "Giảm"} ${decimal(Math.abs(change))} so với 7 ngày trước`;
}
