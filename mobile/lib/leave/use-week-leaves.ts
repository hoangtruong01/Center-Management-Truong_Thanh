import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { addDays, vnClock } from "@/lib/home/vn-clock";
import { localDateKey, slotKey } from "@/lib/schedule/cancelled-slots";
import { fetchLeaveLessons, type LeaveLesson } from "./api";

/**
 * Lessons of the week with their leave request, for the learner's timetable.
 * Asked again each time the screen is shown. Nothing on failure or on a server
 * without leave requests: the timetable then looks as before.
 */
export function useWeekLeaves(studentId: string | undefined, weekStart: Date) {
  const from = localDateKey(weekStart);
  const asked = `${studentId}|${from}`;
  const [found, setFound] = useState<{ asked: string; lessons: Map<string, LeaveLesson> } | null>(null);
  const run = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++run.current;
    if (!studentId) return;
    try {
      const list = await fetchLeaveLessons(studentId, from, localDateKey(addDays(new Date(`${from}T12:00:00`), 6)));
      if (mine !== run.current) return;
      const lessons = new Map(
        list.map((l) => {
          const start = vnClock(l.startTime);
          return [slotKey(l.classId, start, `${start.getHours()}:${start.getMinutes()}`), l];
        }),
      );
      setFound({ asked: `${studentId}|${from}`, lessons });
    } catch {
      // keep what is shown
    }
  }, [studentId, from]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const lessonAt = (classId: string, day: Date, startTime: string) =>
    found?.asked === asked ? found.lessons.get(slotKey(classId, day, startTime)) : undefined;
  return { lessonAt, reload };
}
