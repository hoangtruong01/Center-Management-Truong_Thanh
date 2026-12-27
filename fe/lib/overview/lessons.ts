/** Buổi học cho màn Tổng quan, lấy từ cùng dữ liệu với lịch tuần để hai màn luôn khớp. */
import api from "@/lib/api";
import type { OccurrenceRecord } from "@/lib/attendance/occurrence-status";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { addDays, getStartOfWeek } from "@/lib/schedule/week";
import {
  buildWeekSchedule,
  countRemainingLessons,
  type Lesson,
  type ScheduleClass,
  type ScheduleSession,
} from "@/lib/schedule/week-schedule";

const UPCOMING_DAYS = 7;

export interface DatedLesson {
  date: Date;
  lesson: Lesson;
}

export interface LessonSource {
  classes: readonly ScheduleClass[] | undefined;
  sessions: readonly ScheduleSession[] | undefined;
  records?: readonly OccurrenceRecord[];
}

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** BE tự giới hạn theo người đăng nhập: giáo viên chỉ nhận buổi của mình, gồm cả buổi dạy thay. */
async function fetchSessions(start: Date, end: Date): Promise<ScheduleSession[]> {
  const { data } = await api.get<ScheduleSession[]>("/sessions/schedule", {
    params: { startDate: start.toISOString(), endDate: new Date(end.getTime() - 1).toISOString() },
  });
  return Array.isArray(data) ? data : [];
}

export const fetchTodaySessions = () => {
  const today = startOfDay(new Date());
  return fetchSessions(today, addDays(today, 1));
};

export const fetchThisWeekSessions = () => {
  const monday = getStartOfWeek(new Date());
  return fetchSessions(monday, addDays(monday, 7));
};

const weekOf = (source: LessonSource, date: Date, now: Date) =>
  buildWeekSchedule({
    weekStart: date,
    classes: source.classes,
    sessions: source.sessions,
    records: source.records,
    now,
  });

export function todayLessons(source: LessonSource, now: Date = new Date()): DatedLesson[] {
  const today = weekOf(source, now, now).find((day) => day.isToday);
  return (today?.lessons ?? []).map((lesson) => ({ date: today!.date, lesson }));
}

export const remainingThisWeek = (source: LessonSource, now: Date = new Date()) =>
  countRemainingLessons(weekOf(source, now, now));

/** Các buổi chưa kết thúc trong 7 ngày kể từ hôm nay, gồm cả buổi báo nghỉ. */
export function upcomingLessons(source: LessonSource, now: Date = new Date()): DatedLesson[] {
  const today = startOfDay(now);
  const end = addDays(today, UPCOMING_DAYS);
  return [now, addDays(now, 7)]
    .flatMap((date) => weekOf(source, date, now))
    .filter((day) => day.date >= today && day.date < end)
    .flatMap(({ date, lessons }) =>
      lessons.filter((l) => l.phase !== "past").map((lesson) => ({ date, lesson })),
    );
}

/** "Hôm nay", "Ngày mai", "Chủ Nhật": trong 7 ngày tới mỗi thứ chỉ có một lần. */
export function dayText(date: Date, now: Date = new Date()): string {
  const key = localDateKey(date);
  if (key === localDateKey(now)) return "Hôm nay";
  if (key === localDateKey(addDays(now, 1))) return "Ngày mai";
  return date.toLocaleDateString("vi-VN", { weekday: "long" });
}

/** "P.305"; phòng đã ghi sẵn chữ ("Phòng họp", "P.305") thì giữ nguyên. */
export const roomText = (room: string) => (/^\d/.test(room) ? `P.${room}` : room);

export type TagTone = "red" | "amber" | "gray";

/** Nhãn của buổi khác thường; null với buổi học bình thường. */
export function lessonTag(lesson: Lesson): { text: string; tone: TagTone } | null {
  if (lesson.attendance === "cancelled") return { text: "Nghỉ", tone: "red" };
  if (lesson.kind === "makeup") return { text: "Học bù", tone: "amber" };
  if (lesson.kind === "exam") return { text: "Kiểm tra", tone: "gray" };
  return null;
}
