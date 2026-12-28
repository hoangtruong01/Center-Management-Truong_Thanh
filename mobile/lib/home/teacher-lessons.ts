import api from "@/lib/api";
import { isAutoRecord } from "@/lib/attendance/auto";
import { toLocalNoonISO } from "@/lib/date";
import { recordsOfRow } from "@/lib/schedule/match-slots";
import { refId, type DayLesson, type RawSession } from "./day-lessons";

type AttendanceRecord = { source?: string; virtual?: boolean; status?: string | null };

/**
 * Has someone marked attendance for these lessons? Lines the server filled in
 * by itself do not count. A lesson whose answer failed is left out.
 */
export async function markedLessons(day: Date, started: DayLesson[], all: DayLesson[]): Promise<Record<string, boolean>> {
  const byHand = (list: AttendanceRecord[]) => list.some((r) => !!r.status && !isAutoRecord(r));
  // One question for each class, however many lessons it has today
  const byClass = new Map<string, Promise<AttendanceRecord[]>>();
  const ofClass = (classId: string) => {
    const asked =
      byClass.get(classId) ??
      api
        .get("/attendance/by-class-date", { params: { classId, date: toLocalNoonISO(day) } })
        .then(({ data }) => (Array.isArray(data) ? data : []));
    byClass.set(classId, asked);
    return asked;
  };
  const answers = await Promise.allSettled(
    started.map(async (l) => {
      // The class of a substitute lesson is closed to this teacher
      if (l.tag === "Dạy thay" && l.sessionId) {
        const { data } = await api.get(`/attendance/session/${l.sessionId}/students`);
        return byHand(data?.students ?? []);
      }
      const others = all.filter((x) => x.classId === l.classId);
      return byHand(recordsOfRow(await ofClass(l.classId), l, others));
    }),
  );
  if (started.length && answers.every((a) => a.status === "rejected")) throw new Error("attendance not loaded");
  return Object.fromEntries(started.flatMap((l, i) => {
    const a = answers[i];
    return a.status === "fulfilled" ? [[l.key, a.value]] : [];
  }));
}

/** Lessons of this month the teacher has given. Times on the Vietnam clock. */
export const taughtThisMonth = (sessions: RawSession[], teacherId: string, now: Date): number =>
  sessions.filter((s) => {
    const end = s.endTime as Date;
    const start = s.startTime as Date;
    const who = refId(s.teacherId);
    return (
      s.status !== "cancelled" &&
      s.status !== "pending" &&
      (!who || who === teacherId) &&
      end < now &&
      start.getMonth() === now.getMonth() &&
      start.getFullYear() === now.getFullYear()
    );
  }).length;
