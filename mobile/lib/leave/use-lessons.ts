import { useEffect, useState } from "react";
import { fetchLeaveLessons, leaveError, type LeaveLesson } from "./api";

/** Lessons of a child between two days. `list` null: still loading, or `error`. */
export function useLessons(studentId: string | undefined, from: string, to: string) {
  const [version, setVersion] = useState(0);
  const asked = `${studentId}|${from}|${to}|${version}`;
  const [got, setGot] = useState<{ asked: string; list: LeaveLesson[] | null; error: string | null } | null>(null);

  useEffect(() => {
    if (!studentId) return;
    let alive = true;
    fetchLeaveLessons(studentId, from, to).then(
      (list) => alive && setGot({ asked, list, error: null }),
      (e) => alive && setGot({ asked, list: null, error: leaveError(e, "Không tải được lịch học.") }),
    );
    return () => {
      alive = false;
    };
  }, [asked, studentId, from, to]);

  const current = got?.asked === asked ? got : null;
  return { list: current?.list ?? null, error: current?.error ?? null, reload: () => setVersion((v) => v + 1) };
}
