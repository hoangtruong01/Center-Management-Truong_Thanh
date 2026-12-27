/**
 * Lịch tuần của học sinh và phụ huynh: ghép lịch cố định của lớp (lặp hằng tuần)
 * với buổi học thật (GET /sessions). Mỗi ngày có thể có nhiều buổi, nhiều lớp.
 *
 * - Buổi thường khớp ô cố định (match-slots.ts) thì hiện giờ và phòng của buổi thật.
 * - Buổi không khớp ô nào (buổi lẻ, học bù, kiểm tra) là một dòng riêng.
 * - Buổi chờ duyệt không hiện: chưa chắc diễn ra.
 * - Trạng thái điểm danh chỉ lấy từ bản ghi thật (xem lib/attendance/occurrence-status.ts).
 */
import {
  occurrenceAttendance,
  type OccurrenceAttendance,
  type OccurrenceRecord,
} from "@/lib/attendance/occurrence-status";
import { localDateKey, normalizeHHMM, slotStartDate } from "@/lib/schedule/cancelled-slots";
import { matchSessionsToSlots, refId, toHHMM } from "@/lib/schedule/match-slots";
import { addDays, getStartOfWeek } from "@/lib/schedule/week";

type NamedRef = string | { _id?: string; name?: string } | null | undefined;
type SessionClassRef =
  | string
  | { _id?: string; name?: string; teacherId?: NamedRef }
  | null
  | undefined;

export interface ScheduleClass {
  _id: string;
  name: string;
  teacherId?: NamedRef;
  teacherName?: string;
  status?: string;
  schedule?: Array<{
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    room?: string;
  }>;
}

export interface ScheduleSession {
  _id: string;
  classId?: SessionClassRef;
  className?: string;
  class?: { _id?: string; name?: string; teacher?: { name?: string } };
  startTime: string;
  endTime: string;
  type?: string | null;
  room?: string | null;
  title?: string | null;
  teacherId?: NamedRef;
  status?: string;
  cancelReason?: string | null;
  fixedStart?: string | null;
}

export type LessonKind = "regular" | "makeup" | "exam";
export type LessonPhase = "past" | "in-progress" | "upcoming";

export interface Lesson {
  key: string;
  /** "" với buổi không gắn lớp (họp, tập huấn). */
  classId: string;
  className: string;
  teacherName: string;
  /** Người được gán dạy buổi này; "" khi buổi không gán riêng, tức giáo viên của lớp dạy. */
  teacherId: string;
  /** Giáo viên phụ trách lớp; "" khi lớp chưa có giáo viên hoặc server không trả. */
  classTeacherId: string;
  kind: LessonKind;
  title: string;
  /** "HH:mm" */
  startTime: string;
  endTime: string;
  /** "" khi chưa xếp phòng. */
  room: string;
  /** Có khi ô này gắn với một buổi thật. */
  sessionId?: string;
  attendance: OccurrenceAttendance;
  cancelReason: string;
  phase: LessonPhase;
}

export interface ScheduleDay {
  date: Date;
  isToday: boolean;
  isPast: boolean;
  lessons: Lesson[];
}

/** Nhãn của buổi khác buổi thường. */
const LESSON_KIND_LABEL: Record<Exclude<LessonKind, "regular">, string> = {
  makeup: "Học bù",
  exam: "Kiểm tra",
};

/** Nhãn của buổi chưa có điểm danh. */
export const LESSON_PHASE_LABEL: Record<LessonPhase, string> = {
  upcoming: "⏭ Sắp học",
  "in-progress": "🟢 Đang học",
  past: "Chưa điểm danh",
};

/** "Kiểm tra: Giữa kỳ"; tiêu đề đã có sẵn nhãn thì không lặp lại. "" với buổi thường. */
export function lessonKindText(lesson: Lesson): string {
  if (lesson.kind === "regular") return "";
  const label = LESSON_KIND_LABEL[lesson.kind];
  if (!lesson.title) return label;
  return lesson.title.toLowerCase().startsWith(label.toLowerCase())
    ? lesson.title
    : `${label}: ${lesson.title}`;
}

const refName = (ref: NamedRef) => (typeof ref === "string" ? undefined : ref?.name);
const toKind = (type?: string | null): LessonKind =>
  type === "makeup" || type === "exam" ? type : "regular";

function phaseOf(start: Date | null, end: Date | null, now: Date): LessonPhase {
  if (end && end <= now) return "past";
  if (start && start <= now && end) return "in-progress";
  return "upcoming";
}

export function buildWeekSchedule(input: {
  weekStart: Date;
  classes: readonly ScheduleClass[] | undefined;
  sessions: readonly ScheduleSession[] | undefined;
  records: readonly OccurrenceRecord[] | undefined;
  now?: Date;
}): ScheduleDay[] {
  const { classes = [], records, now = new Date() } = input;
  const weekStart = getStartOfWeek(input.weekStart);
  const classById = new Map(classes.map((c) => [c._id, c]));
  const isActive = (c: ScheduleClass) => !c.status || c.status === "active";
  const todayKey = localDateKey(now);

  const sessionsByDay = new Map<string, ScheduleSession[]>();
  for (const session of input.sessions ?? []) {
    if (session.status === "pending") continue;
    const start = new Date(session.startTime);
    if (Number.isNaN(start.getTime())) continue;
    const cls = classById.get(refId(session.classId));
    if (cls && !isActive(cls)) continue;
    const key = localDateKey(start);
    const list = sessionsByDay.get(key);
    if (list) list.push(session);
    else sessionsByDay.set(key, [session]);
  }

  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart, i);
    const dateKey = localDateKey(date);
    const daySessions = sessionsByDay.get(dateKey) ?? [];

    const slots = classes.filter(isActive).flatMap((cls) =>
      (cls.schedule ?? [])
        .filter((slot) => slot.dayOfWeek === date.getDay())
        .map((slot) => ({
          cls,
          slot,
          classId: cls._id,
          startTime: slot.startTime,
          start: slotStartDate(date, slot.startTime),
          end: slotStartDate(date, slot.endTime),
        })),
    );

    const { matched, used } = matchSessionsToSlots(slots, daySessions);

    const lessonFrom = (
      cls: ScheduleClass | undefined,
      session: ScheduleSession | undefined,
      slot: (typeof slots)[number] | undefined,
      key: string,
    ): Lesson => {
      const start = session ? new Date(session.startTime) : slot!.start;
      const end = session ? new Date(session.endTime) : slot!.end;
      const classId = cls?._id ?? refId(session?.classId);
      const sessionClass = typeof session?.classId === "object" ? session.classId : undefined;
      const title = session?.title?.trim() ?? "";
      return {
        key,
        classId,
        className:
          cls?.name ??
          session?.class?.name ??
          session?.className ??
          refName(session?.classId) ??
          (classId ? "Lớp học" : title || "Buổi không gắn lớp"),
        teacherName:
          refName(session?.teacherId) ?? cls?.teacherName ?? session?.class?.teacher?.name ?? "",
        teacherId: refId(session?.teacherId),
        classTeacherId: refId(cls?.teacherId ?? sessionClass?.teacherId),
        kind: toKind(session?.type),
        title,
        startTime: session ? toHHMM(start!) : normalizeHHMM(slot!.slot.startTime),
        endTime: session ? toHHMM(end!) : normalizeHHMM(slot!.slot.endTime),
        room: session?.room?.trim() || slot?.slot.room?.trim() || "",
        sessionId: session?._id,
        // Ô không có buổi thật thì chỉ nhận điểm danh theo ngày khi hôm đó lớp không có
        // buổi nào khác, để không lấy nhầm điểm danh của buổi bù.
        attendance:
          !session && daySessions.some((s) => refId(s.classId) === classId)
            ? null
            : occurrenceAttendance({ session, records, classId, day: date }),
        cancelReason: session?.status === "cancelled" ? (session.cancelReason ?? "").trim() : "",
        phase: phaseOf(start, end, now),
      };
    };

    const lessons = [
      ...slots.map((s) =>
        lessonFrom(s.cls, matched.get(s), s, `${s.cls._id}-${dateKey}-${s.slot.startTime}`),
      ),
      ...daySessions
        .filter((s) => !used.has(s._id))
        .map((s) => lessonFrom(classById.get(refId(s.classId)), s, undefined, s._id)),
    ].sort(
      (a, b) =>
        a.startTime.localeCompare(b.startTime) || a.className.localeCompare(b.className, "vi"),
    );

    return {
      date,
      isToday: dateKey === todayKey,
      isPast: dateKey < todayKey,
      lessons,
    };
  });
}

/** Số buổi chưa kết thúc và không bị nghỉ, trong các ngày đã cho. */
export function countRemainingLessons(days: readonly ScheduleDay[]): number {
  return days.reduce(
    (sum, day) =>
      sum +
      day.lessons.filter((l) => l.phase !== "past" && l.attendance !== "cancelled").length,
    0,
  );
}

/**
 * Ngày xa nhất xem được trên lịch: ít nhất là tuần sau (lịch cố định đã biết),
 * xa hơn nếu đã có buổi học được xếp.
 */
export function lastScheduleDate(
  sessions: readonly ScheduleSession[] | undefined,
  now: Date,
): Date {
  let last = addDays(now, 7);
  for (const s of sessions ?? []) {
    if (s.status !== "approved") continue;
    const start = new Date(s.startTime);
    if (start > last) last = start;
  }
  return last;
}
