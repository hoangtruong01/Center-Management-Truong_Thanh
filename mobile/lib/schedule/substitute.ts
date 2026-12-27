/**
 * Lessons a teacher gives in someone else's class ("Dạy thay"). The class is
 * not in their class list, so its name, subject and weekly slots come from the
 * session itself (GET /sessions/schedule fills in classId and teacherId).
 */
import { getSubjectLabel } from "@/lib/constants/subjects";
import { dayOf, extraFields, matchDay, slotFields } from "./match-slots";
import type { TimetableItem } from "./constants";

const refId = (v: any): string => (v && typeof v === "object" ? String(v._id ?? "") : String(v ?? ""));

/** Assigned to this teacher while the class belongs to someone else, or to nobody. */
export function isSubstitute(session: any, teacherId: string | undefined): boolean {
  const cls = session?.classId;
  return (
    !!teacherId &&
    !!cls?._id &&
    refId(session.teacherId) === teacherId &&
    refId(cls.teacherId) !== teacherId
  );
}

/** Rows of one day. A weekly slot without a session of theirs is the class teacher's: left out. */
export function substituteRows(date: Date, sessions: any[], teacherId: string | undefined): TimetableItem[] {
  const mine = sessions.filter((s) => isSubstitute(s, teacherId));
  const classes = [...new Map(mine.map((s) => [String(s.classId._id), s.classId])).values()];
  const day = matchDay<any>(date, classes, mine);
  const about = (cls: any) => ({
    classId: String(cls._id),
    className: cls.name || "Lớp học",
    subject: getSubjectLabel(cls.subject || "Chưa xác định"),
    isSubstitute: true,
  });
  return [
    ...day.slots.filter((m) => m.session).map((m) => ({ ...about(m.cls), ...slotFields(m) })),
    ...day.extras.map((s) => ({ ...about(s.classId), ...extraFields(s) })),
  ];
}

/** Ids of the lessons to teach as a substitute on that day. */
export const substituteSessionIds = (date: Date, sessions: any[], teacherId: string | undefined): string[] =>
  dayOf(date, sessions)
    .filter((s) => isSubstitute(s, teacherId) && s.status !== "cancelled")
    .map((s) => String(s._id));
