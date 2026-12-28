import { useCallback, useEffect, useState } from "react";
import type { GradeSummary } from "@/lib/grades/grade-summary";
import { logError } from "@/lib/log";
import {
  studentGradingService,
  type StudentGradeRecord,
} from "@/lib/services/student-grading.service";

interface Result {
  childId: string;
  grades?: StudentGradeRecord[];
  gradesFailed?: boolean;
  summary?: GradeSummary;
}

const NO_GRADES: StudentGradeRecord[] = [];

/** Điểm của con đang chọn. Kết quả kèm mã con để không lẫn điểm của con vừa xem trước đó. */
export function useChildGrades(childId: string | undefined) {
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!childId) return;
    let cancelled = false;
    const add = (part: Omit<Result, "childId">) => {
      if (cancelled) return;
      setResult((old) => ({ ...(old?.childId === childId && old), childId, ...part }));
    };
    studentGradingService
      .getMyGrades(childId)
      .then((grades) => add({ grades, gradesFailed: false }))
      .catch((err: unknown) => {
        logError("Không tải được điểm của con:", err);
        add({ gradesFailed: true });
      });
    studentGradingService
      .getSummary(childId)
      .then((summary) => add({ summary }))
      .catch((err: unknown) => logError("Không tải được điểm trung bình của con:", err));
    return () => {
      cancelled = true;
    };
  }, [childId, attempt]);

  const own = result && result.childId === childId ? result : null;
  return {
    grades: own?.grades ?? NO_GRADES,
    isLoading: !own?.grades && !own?.gradesFailed,
    failed: !own?.grades && !!own?.gradesFailed,
    /** Điểm trung bình và hạng do server tính; null khi chưa tải được. */
    summary: own?.summary ?? null,
    retry: useCallback(() => {
      setResult(null);
      setAttempt((n) => n + 1);
    }, []),
  };
}

export type ChildGrades = ReturnType<typeof useChildGrades>;
