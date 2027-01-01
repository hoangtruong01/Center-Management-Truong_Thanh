import { useEffect, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { normalizeHHMM } from "@/lib/schedule/cancelled-slots";
import type { TimetableItem } from "@/lib/schedule/constants";

export interface LinkedLesson {
  classId: string;
  /** "2027-01-05" */
  date: string;
  startTime: string;
}

export const findLesson = (timetable: TimetableItem[], wanted: LinkedLesson): TimetableItem | null => {
  const same = timetable.filter(
    (t) => t.classId === wanted.classId && normalizeHHMM(t.startTime) === normalizeHHMM(wanted.startTime),
  );
  return same.find((t) => !t.isCancelledSlot && t.sessionStatus !== "cancelled") ?? same[0] ?? null;
};

/**
 * A reminder opens "/(tabs)/schedule?classId=&date=&startTime=": the lesson to
 * mark, until `done`. `asked` counts the taps, so that the week is loaded again.
 */
export function useLessonLink() {
  const { classId, date, startTime } = useLocalSearchParams<Partial<LinkedLesson> & Record<string, string>>();
  const [link, setLink] = useState<{ asked: number; wanted: LinkedLesson | null }>({ asked: 0, wanted: null });
  useEffect(() => {
    if (!classId || !date || !startTime) return;
    setLink((l) => ({ asked: l.asked + 1, wanted: { classId, date, startTime } }));
    // Cleared: the same notification can be tapped again
    router.setParams({ classId: undefined, date: undefined, startTime: undefined });
  }, [classId, date, startTime]);
  return { ...link, done: () => setLink((l) => ({ ...l, wanted: null })) };
}
