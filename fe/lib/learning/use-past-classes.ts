import { useCallback, useEffect, useState } from "react";
import type { PastClass } from "@/lib/learning/api";
import { fetchPastClasses } from "@/lib/learning/family";
import { logWarn } from "@/lib/log";

interface Result {
  studentId: string;
  items: PastClass[] | null;
  failed: boolean;
}

/** Lớp đã học. Không truyền `studentId` thì không tải. Kết quả kèm mã học sinh để không lẫn giữa các con. */
export function usePastClasses(studentId: string | undefined) {
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!studentId) return;
    let ignore = false;
    fetchPastClasses(studentId).then(
      (items) => {
        if (!ignore) setResult({ studentId, items, failed: false });
      },
      (error: unknown) => {
        logWarn("Không tải được lớp đã học:", error);
        if (!ignore) setResult({ studentId, items: null, failed: true });
      },
    );
    return () => {
      ignore = true;
    };
  }, [studentId, attempt]);

  const own = result && result.studentId === studentId ? result : null;
  return {
    /** null khi chưa tải xong, tải hỏng hoặc máy chủ chưa có tính năng này. */
    items: own?.items ?? null,
    failed: !!own?.failed,
    retry: useCallback(() => {
      setResult(null);
      setAttempt((n) => n + 1);
    }, []),
  };
}

export type PastClasses = ReturnType<typeof usePastClasses>;
