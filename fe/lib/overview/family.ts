/** Lịch của mọi con trong một lần tải, để phụ huynh nhiều con thấy cả nhà cùng lúc. */
import api from "@/lib/api";
import {
  fetchTwoWeekSessions,
  todayLessons,
  upcomingLessons,
  type DatedLesson,
} from "@/lib/overview/lessons";
import { childNames, toDayLessons, type DayLesson } from "@/lib/overview/today";
import { onVnClock } from "@/lib/overview/vn-clock";
import { refId } from "@/lib/schedule/match-slots";
import type { ScheduleClass, ScheduleSession } from "@/lib/schedule/week-schedule";

type FamilyClass = ScheduleClass & { subject?: string };

export type ClassesByChild = Readonly<Record<string, readonly FamilyClass[]>>;

export interface FamilySchedule {
  classes: ClassesByChild;
  sessions: ScheduleSession[];
}

/** Buổi học của mọi con trong một lần gọi; lớp thì server chỉ trả theo từng con. */
export async function fetchFamilySchedule(childIds: readonly string[]): Promise<FamilySchedule> {
  const [sessions, ...lists] = await Promise.all([
    fetchTwoWeekSessions(),
    ...childIds.map((studentId) =>
      api.get<FamilyClass[]>("/classes", { params: { studentId } }).then(({ data }) => data),
    ),
  ]);
  return {
    classes: Object.fromEntries(childIds.map((id, i) => [id, lists[i]])),
    sessions,
  };
}

export interface ChildDay {
  id: string;
  name: string;
  /** Tên gọi; hai con trùng tên thì thêm tên đệm. */
  short: string;
  today: DayLesson[];
  upcoming: DatedLesson[];
}

/** Hai con học cùng lớp thì buổi đó có ở cả hai con. `now` theo đồng hồ Việt Nam. */
export function familyDays(
  children: ReadonlyArray<{ _id: string; name: string }>,
  { classes, sessions }: FamilySchedule,
  now: Date,
): ChildDay[] {
  const names = childNames(children.map(({ name }) => name));
  return children.map(({ _id, name }, i) => {
    const own = classes[_id] ?? [];
    const ids = new Set(own.map((c) => c._id));
    const source = onVnClock({
      classes: own,
      sessions: sessions.filter((session) => ids.has(refId(session.classId))),
    });
    return {
      id: _id,
      name,
      short: names[i],
      today: toDayLessons(
        todayLessons(source, now).map(({ lesson }) => lesson),
        (classId) => own.find((c) => c._id === classId)?.subject,
      ),
      upcoming: upcomingLessons(source, now),
    };
  });
}

/** Buổi sắp tới của cả nhà theo thứ tự thời gian; nhiều con thì ghi "Minh học Toán 9A". */
export const familyUpcoming = (family: readonly ChildDay[]): DatedLesson[] =>
  family
    .flatMap(({ short, upcoming }) =>
      upcoming.map(({ date, lesson }) => ({
        date,
        lesson:
          family.length > 1 ? { ...lesson, className: `${short} học ${lesson.className}` } : lesson,
      })),
    )
    .sort(
      (a, b) =>
        a.date.getTime() - b.date.getTime() || a.lesson.startTime.localeCompare(b.lesson.startTime),
    );
