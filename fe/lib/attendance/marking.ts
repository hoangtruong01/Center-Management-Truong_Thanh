/** Giờ mở điểm danh theo máy chủ (ATT-06): đã tính giờ buổi thật và thời gian bảo trì. */
import api from "@/lib/api";
import { logWarn } from "@/lib/log";
import { vnClock } from "@/lib/overview/vn-clock";
import { localDateKey, normalizeHHMM } from "@/lib/schedule/cancelled-slots";
import type { MarkingTime, MarkingWindow } from "@/lib/schedule/class-time";
import type { Lesson } from "@/lib/schedule/week-schedule";

export interface ServerMarking {
  state: MarkingTime["state"];
  windows: { opensAt: string; closesAt: string }[];
  nextOpenAt: string | null;
}

/** null khi BE cũ chưa trả. */
export const toWindows = (marking: ServerMarking | null | undefined): MarkingWindow[] | null =>
  marking?.windows?.length
    ? marking.windows.map(({ opensAt, closesAt }) => ({ opensAt: vnClock(opensAt), closesAt: vnClock(closesAt) }))
    : null;

/** Ô lịch cố định chưa có bản ghi buổi. Không tải được thì null, nơi gọi tính theo giờ buổi. */
export async function fetchLessonWindows(lesson: Lesson, date: Date): Promise<MarkingWindow[] | null> {
  try {
    const { data } = await api.get<{ marking?: ServerMarking }>("/attendance/marking", {
      params: { classId: lesson.classId, date: localDateKey(date), startTime: normalizeHHMM(lesson.startTime) },
    });
    return toWindows(data.marking);
  } catch (error) {
    logWarn("Không tải được giờ mở điểm danh:", error);
    return null;
  }
}

export type Closed = MarkingTime;

/** Lỗi 409 ATTENDANCE_CLOSED nói vì sao không ghi được và khi nào mở lại. */
export function closedBy(error: unknown): Closed {
  const body = (
    error as {
      response?: { data?: { state?: Closed["state"]; nextOpenAt?: string | null; lockedAt?: string | null } };
    }
  ).response?.data;
  const until = body?.nextOpenAt ?? body?.lockedAt;
  return {
    state: body?.nextOpenAt ? (body.state ?? "paused") : "locked",
    until: until ? vnClock(until) : null,
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "19:45" của một giờ theo đồng hồ Việt Nam. */
export const clockText = (time: Date | null) => (time ? `${pad(time.getHours())}:${pad(time.getMinutes())}` : "");
