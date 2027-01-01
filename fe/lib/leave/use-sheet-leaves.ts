import { useCallback, useEffect, useState } from "react";
import { toLocalDateString } from "@/lib/date";
import { fetchDayLeaves, type DayLeave } from "@/lib/leave/attendance";
import { useLeaveVersion } from "@/lib/leave/updates";
import { logWarn } from "@/lib/log";

/**
 * Đơn của lớp trong ngày, cho bảng điểm danh đang mở; tải lại khi có đơn vừa được trả lời.
 * null: chưa tải xong. Không tải được thì vẫn điểm danh được, server tự ghi có phép.
 */
export function useSheetLeaves(classId: string, date: Date) {
  const day = toLocalDateString(date);
  const version = useLeaveVersion();
  const [leaves, setLeaves] = useState<DayLeave[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let ignore = false;
    fetchDayLeaves(classId, day).then(
      (list) => {
        if (ignore) return;
        setLeaves(list);
        setFailed(false);
      },
      (error: unknown) => {
        logWarn("Không tải được đơn xin nghỉ của buổi:", error);
        if (ignore) return;
        setLeaves((old) => old ?? []);
        setFailed(true);
      },
    );
    return () => {
      ignore = true;
    };
  }, [classId, day, version, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { leaves, failed, reload };
}
