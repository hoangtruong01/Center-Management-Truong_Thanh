import { useCallback, useEffect, useMemo, useState } from "react";
import api from "@/lib/api";
import { logWarn } from "@/lib/log";
import { addDays, getStartOfWeek } from "@/lib/schedule/week";
import {
  buildWeekSchedule,
  lastScheduleDate,
  type ScheduleClass,
  type ScheduleSession,
} from "@/lib/schedule/week-schedule";

/** Tìm buổi bù, buổi kiểm tra đã xếp trong khoảng này để biết xem được tới tuần nào. */
const LOOKAHEAD_DAYS = 180;

/** BE tự giới hạn theo giáo viên đăng nhập, gồm cả buổi dạy thay ở lớp khác. */
async function fetchSessions(start: Date, end: Date, status?: string): Promise<ScheduleSession[]> {
  const { data } = await api.get<ScheduleSession[]>("/sessions/schedule", {
    params: { startDate: start.toISOString(), endDate: end.toISOString(), status },
  });
  return Array.isArray(data) ? data : [];
}

/** Lịch dạy một tuần: lịch cố định ghép với buổi thật (học bù, kiểm tra, buổi nghỉ). */
export function useTeacherWeek(weekStart: Date, classes: readonly ScheduleClass[]) {
  const [sessions, setSessions] = useState<ScheduleSession[]>([]);
  const [failed, setFailed] = useState(false);
  /** Lần tải gần nhất đã xong. */
  const [loaded, setLoaded] = useState<{ weekStart: Date; reloadKey: number } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [lastDate, setLastDate] = useState(() => lastScheduleDate([], new Date()));

  useEffect(() => {
    let ignore = false;
    const start = getStartOfWeek(weekStart);
    fetchSessions(start, new Date(addDays(start, 7).getTime() - 1)).then(
      (list) => {
        if (ignore) return;
        setSessions(list);
        // Buổi vừa dời sang tuần xa hơn: ô chọn tuần phải có tuần đó.
        setLastDate((last) => {
          const date = lastScheduleDate(list, new Date());
          return date > last ? date : last;
        });
        setFailed(false);
        setLoaded({ weekStart, reloadKey });
      },
      (err: unknown) => {
        // Giữ danh sách cũ, không làm ô nghỉ hiện lại như buổi thường.
        logWarn("Không tải được buổi học trong tuần:", err);
        if (!ignore) setFailed(true);
      },
    );
    return () => {
      ignore = true;
    };
  }, [weekStart, reloadKey]);

  useEffect(() => {
    let ignore = false;
    const now = new Date();
    fetchSessions(now, addDays(now, LOOKAHEAD_DAYS), "approved").then(
      (list) => {
        if (ignore) return;
        const date = lastScheduleDate(list, now);
        setLastDate((last) => (date > last ? date : last));
      },
      (err: unknown) => logWarn("Không tải được các buổi sắp tới:", err),
    );
    return () => {
      ignore = true;
    };
  }, []);

  const days = useMemo(
    () => buildWeekSchedule({ weekStart, classes, sessions, records: undefined }),
    [weekStart, classes, sessions],
  );
  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  /** Buổi thật của đúng tuần đang xem đã về; false trong lúc tải, tải lại hoặc tải lỗi. */
  const isReady = loaded?.weekStart === weekStart && loaded.reloadKey === reloadKey;

  return { days, lastDate, isReady, failed, reload };
}
