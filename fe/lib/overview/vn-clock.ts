/**
 * Đồng hồ Việt Nam. Các hàm ghép lịch đọc giờ và ngày theo giờ máy; Date tạo ở đây đọc ra
 * đúng giờ Việt Nam kể cả khi máy đặt múi giờ khác. Trên máy ở Việt Nam thì không đổi gì.
 */
import type { LessonSource } from "@/lib/overview/lessons";

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export function vnClock(value: Date | string | number): Date {
  const d = new Date(new Date(value).getTime() + VN_OFFSET_MS);
  return new Date(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds(),
    d.getUTCMilliseconds(),
  );
}

const shift = (time: string) => {
  const date = vnClock(time);
  return Number.isNaN(date.getTime()) ? time : date.toISOString();
};

/** Buổi học và điểm danh với giờ đã đổi sang đồng hồ Việt Nam, để đưa vào các hàm ghép lịch. */
export function onVnClock(source: LessonSource): LessonSource {
  return {
    classes: source.classes,
    sessions: source.sessions?.map((session) => ({
      ...session,
      startTime: shift(session.startTime),
      endTime: shift(session.endTime),
      fixedStart: session.fixedStart && shift(session.fixedStart),
    })),
    records: source.records?.map((record) => {
      const session = record.sessionId;
      if (!session || typeof session === "string" || !("startTime" in session) || !session.startTime) {
        return record;
      }
      return { ...record, sessionId: { ...session, startTime: shift(session.startTime) } };
    }),
  };
}
