import { useEffect, useState } from "react";
import { toLocalDateString } from "@/lib/date";
import { fetchLeaveLessons, type LeaveLesson } from "@/lib/leave/api";
import { logWarn } from "@/lib/log";
import { vnClock } from "@/lib/overview/vn-clock";
import { slotKey } from "@/lib/schedule/cancelled-slots";
import { toHHMM } from "@/lib/schedule/match-slots";
import { addDays } from "@/lib/schedule/week";
import type { Lesson } from "@/lib/schedule/week-schedule";

/**
 * Các buổi trong tuần kèm đơn xin nghỉ, để gắn lên Lịch học.
 * Không tải được thì lịch vẫn hiện như thường, chỉ không có nhãn và nút xin nghỉ.
 */
export function useWeekLeaves(studentId: string | undefined, weekStart: Date, version: number) {
  const from = toLocalDateString(weekStart);
  const asked = `${studentId}|${from}`;
  const [found, setFound] = useState<{ asked: string; lessons: Map<string, LeaveLesson> }>();

  useEffect(() => {
    if (!studentId) return;
    let ignore = false;
    const to = toLocalDateString(addDays(new Date(`${from}T12:00:00`), 6));
    fetchLeaveLessons(studentId, from, to).then(
      (list) => {
        if (ignore) return;
        const lessons = new Map<string, LeaveLesson>();
        for (const lesson of list) {
          const start = vnClock(lesson.startTime);
          lessons.set(slotKey(lesson.classId, start, toHHMM(start)), lesson);
          if (lesson.sessionId) lessons.set(lesson.sessionId, lesson);
        }
        setFound({ asked: `${studentId}|${from}`, lessons });
      },
      (error: unknown) => logWarn("Không tải được đơn xin nghỉ của tuần:", error),
    );
    return () => {
      ignore = true;
    };
  }, [studentId, from, version]);

  return (lesson: Lesson, date: Date): LeaveLesson | undefined =>
    found?.asked === asked
      ? (found.lessons.get(lesson.sessionId ?? "") ??
        found.lessons.get(slotKey(lesson.classId, date, lesson.startTime)))
      : undefined;
}
