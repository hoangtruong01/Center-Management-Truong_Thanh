import { useCallback, useMemo, useRef, useState } from "react";
import { bestRank, classAverages, loadStudentGrades, type StudentGrades } from "./summary";

const EMPTY: StudentGrades = { grades: [], summary: null };

/**
 * Average, rank and per-class averages for the home screen.
 * Another student (parent switching child): the previous numbers are dropped at
 * once. Same student and a failed refresh: the numbers already shown stay.
 */
export function useStudentGrades() {
  const [data, setData] = useState<StudentGrades>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const shownFor = useRef<string | null>(null);
  // Only the latest request may update the screen
  const run = useRef(0);

  const load = useCallback(async (studentId: string) => {
    const id = ++run.current;
    if (shownFor.current !== studentId) {
      shownFor.current = studentId;
      setData(EMPTY);
    }
    setFailed(false);
    setLoading(true);
    try {
      const next = await loadStudentGrades(studentId);
      if (id !== run.current) return;
      setData((prev) => (next.summary ? next : { ...next, summary: prev.summary }));
      setFailed(!next.summary);
    } catch {
      if (id === run.current) setFailed(true);
    } finally {
      if (id === run.current) setLoading(false);
    }
  }, []);

  return useMemo(() => {
    // Nothing asked yet, or no grade at all: null ("Chưa có điểm")
    const unknown = loading || failed ? undefined : null;
    return {
      load,
      loading,
      failed,
      average: data.summary ? data.summary.average10 : unknown,
      best: bestRank(data.summary),
      classes: classAverages(data),
      records: data.grades,
    };
  }, [data, loading, failed, load]);
}

export type HomeGrades = ReturnType<typeof useStudentGrades>;
