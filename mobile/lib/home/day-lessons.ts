/**
 * Lessons of one day for the home screen, paired the same way as the schedule
 * screen (matchDay, substituteRows), so both always show the same day.
 */
import { getSubjectLabel } from "@/lib/constants/subjects";
import { normalizeHHMM } from "@/lib/schedule/cancelled-slots";
import type { TimetableItem } from "@/lib/schedule/constants";
import { extraFields, matchDay, slotFields, type WeeklySlot } from "@/lib/schedule/match-slots";
import { isSubstitute, substituteRows } from "@/lib/schedule/substitute";
import { extraKind } from "@/lib/schedule/week-marks";
import { vnClock } from "./vn-clock";

export interface HomeClass {
  _id: string;
  name: string;
  subject: string;
  teacherId?: unknown;
  branchId?: unknown;
  studentIds?: unknown[];
  maxStudents?: number;
  schedule?: WeeklySlot[];
}

/** As GET /sessions/schedule and /sessions/student give them. */
export type RawSession = Record<string, unknown>;

export interface DayLesson {
  key: string;
  classId: string;
  name: string;
  subject: string;
  /** Minutes since midnight in Vietnam. */
  from: number;
  to: number;
  room?: string;
  /** "Nghỉ", "Học bù", "Kiểm tra", "Dạy thay"…; none for an ordinary lesson. */
  tag?: string;
  /** Does not take place. */
  off: boolean;
  /** An extra lesson an admin has not approved yet: shown, not counted. */
  unsure: boolean;
  sessionId?: string;
  sessionStatus?: string;
}

export interface LessonSource {
  classes: HomeClass[];
  sessions: RawSession[];
  /** Students and parents do not see lessons waiting for approval. */
  learner?: boolean;
  /** Only this teacher's lessons, with those given in someone else's class. */
  teacherId?: string;
}

export const refId = (v: unknown): string =>
  v && typeof v === "object" ? String((v as { _id?: unknown })._id ?? "") : v ? String(v) : "";

/**
 * Sessions of these classes. matchDay gives a row to every makeup and exam it
 * gets, also of a class it does not know: with one list for several children or
 * branches, take out what belongs to the others first.
 */
export function sessionsOf(sessions: RawSession[], classes: { _id: string }[]): RawSession[] {
  const ids = new Set(classes.map((c) => c._id));
  return sessions.filter((s) => ids.has(refId(s.classId)));
}

const minutes = (hhmm: string) => {
  const [h, m] = normalizeHHMM(hhmm).split(":").map(Number);
  return h * 60 + m;
};

const TIMES = ["startTime", "endTime", "fixedStart"];
/** Sessions whose times read as in Vietnam. */
export const onVnClock = (sessions: RawSession[]): RawSession[] =>
  sessions.map((s) => ({
    ...s,
    ...Object.fromEntries(TIMES.filter((k) => s[k]).map((k) => [k, vnClock(s[k] as string)])),
  }));

function tagOf(row: TimetableItem): string | undefined {
  if (row.sessionStatus === "cancelled") return "Nghỉ";
  if (row.sessionStatus === "pending") return "Chờ duyệt";
  if (row.isSubstitute) return "Dạy thay";
  return row.isIrregular ? extraKind(row.sessionType) : undefined;
}

function toLesson(row: TimetableItem): DayLesson | null {
  const from = minutes(row.startTime);
  let to = minutes(row.endTime);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  if (to <= from) to = 24 * 60;
  return {
    key: row.sessionId || `${row.classId}-${from}`,
    classId: row.classId,
    name: row.className,
    subject: row.subject,
    from,
    to,
    room: String(row.room ?? "").trim() || undefined,
    tag: tagOf(row),
    off: row.sessionStatus === "cancelled",
    unsure: !!row.isIrregular && row.sessionStatus === "pending",
    sessionId: row.sessionId,
    sessionStatus: row.sessionStatus,
  };
}

/** `day` and the times of `sessions` are on the Vietnam clock (vnClock, onVnClock). */
export function lessonsOn(day: Date, { classes, sessions, learner = false, teacherId }: LessonSource): DayLesson[] {
  const own = teacherId ? sessions.filter((s) => !isSubstitute(s, teacherId)) : sessions;
  const plan = matchDay(day, classes, own, { hidePending: learner });
  const nameOf = (session: RawSession) => {
    const given = session.classId as Partial<HomeClass> | string | null | undefined;
    const cls = classes.find((c) => c._id === refId(given));
    const info = given && typeof given === "object" ? given : cls;
    return {
      classId: refId(given),
      className: info?.name || cls?.name || "Buổi học bất thường",
      subject: getSubjectLabel(info?.subject || cls?.subject || "Chưa xác định"),
    };
  };
  const rows: TimetableItem[] = [
    ...plan.slots
      .filter((m) => !teacherId || refId(m.cls.teacherId) === teacherId)
      .map((m) => ({
        classId: m.cls._id,
        className: m.cls.name,
        subject: m.cls.subject || "Chưa xác định",
        ...slotFields(m),
      })),
    ...plan.extras
      .filter((s) => !(learner && s.status === "cancelled"))
      .map((s) => ({ ...nameOf(s), ...extraFields(s) })),
    ...(teacherId ? substituteRows(day, sessions, teacherId) : []),
  ];
  return rows
    .map(toLesson)
    .filter((l): l is DayLesson => l !== null)
    .sort((a, b) => a.from - b.from || a.name.localeCompare(b.name, "vi"));
}
