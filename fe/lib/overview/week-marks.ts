/** Chuyên cần từng ngày của tuần này, từ điểm danh thật. Giờ theo đồng hồ Việt Nam. */
import type { AttendanceMark, OccurrenceRecord } from "@/lib/attendance/occurrence-status";
import { getStartOfWeek, isSameWeek, WEEKDAY_LABELS } from "@/lib/schedule/week";

export type DayMark = AttendanceMark | "today" | "none";

export interface WeekDay {
  label: string;
  mark: DayMark;
}

/** Ngày có nhiều buổi: có buổi vắng thì hiện vắng. */
const WORST_FIRST: AttendanceMark[] = ["absent", "late", "excused", "present"];

function markedDays(records: readonly OccurrenceRecord[], now: Date) {
  return records.flatMap(({ status, sessionId }) => {
    const mark = WORST_FIRST.find((m) => m === status);
    if (!mark || !sessionId || typeof sessionId === "string") return [];
    if (!("startTime" in sessionId) || !sessionId.startTime) return [];
    const date = new Date(sessionId.startTime);
    return isSameWeek(date, now) ? { day: weekdayIndex(date), mark } : [];
  });
}

/** 0 là thứ Hai. */
const weekdayIndex = (date: Date) =>
  Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() -
    getStartOfWeek(date).getTime()) / 86_400_000);

/** `leftToday`: số buổi hôm nay chưa kết thúc. */
export function weekMarks(
  records: readonly OccurrenceRecord[],
  now: Date,
  leftToday: number,
): { days: WeekDay[]; summary: string } {
  const marked = markedDays(records, now);
  const today = weekdayIndex(now);
  const days = WEEKDAY_LABELS.map((label, i): WeekDay => {
    const marks = marked.filter(({ day }) => day === i).map(({ mark }) => mark);
    return {
      label,
      mark: WORST_FIRST.find((m) => marks.includes(m)) ?? (i === today && leftToday > 0 ? "today" : "none"),
    };
  });

  const count = (mark: AttendanceMark) => marked.filter((m) => m.mark === mark).length;
  const total = marked.length;
  const came = count("present") + count("late");
  const parts = [
    came === total ? `Có mặt cả ${total} buổi` : `Có mặt ${came} trên ${total} buổi`,
    count("late") > 0 && `đi muộn ${count("late")}`,
    count("absent") > 0 && `vắng ${count("absent")}`,
    count("excused") > 0 && `nghỉ có phép ${count("excused")}`,
  ].filter(Boolean);
  const summary = total ? `${parts.join(", ")}.` : "Tuần này chưa có buổi nào được điểm danh.";
  return { days, summary: leftToday > 0 ? `${summary} Còn ${leftToday} buổi hôm nay.` : summary };
}
