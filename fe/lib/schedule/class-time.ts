import { normalizeHHMM } from "@/lib/schedule/cancelled-slots";

/** Các mốc mở điểm danh của giáo viên (ATT-06), phút. */
export interface MarkingRules {
  /** Lượt 1: từ lúc bắt đầu buổi. */
  firstWindowMinutes: number;
  /** Lượt 2 mở trước giờ tan bao lâu. */
  reopenBeforeEndMinutes: number;
  /** Lượt 2 đóng sau giờ tan bao lâu. */
  closeAfterEndMinutes: number;
}

/** Dùng khi server chưa trả mốc (GET /attendance/rules). */
export const DEFAULT_MARKING_RULES: MarkingRules = {
  firstWindowMinutes: 60,
  reopenBeforeEndMinutes: 15,
  closeAfterEndMinutes: 30,
};

/** Một lượt mở, theo đồng hồ Việt Nam (vnClock). Đúng lúc đóng là đã khóa. */
export interface MarkingWindow {
  opensAt: Date;
  closesAt: Date;
}

/**
 * Giáo viên điểm danh được buổi này chưa:
 * - not_open: chưa tới giờ học.
 * - open: đang trong lượt 1 hoặc lượt 2, `until` là lúc đóng.
 * - paused: giữa hai lượt, `until` là lúc mở lại.
 * - locked: đã khóa từ `until`, chỉ admin sửa được.
 */
export interface MarkingTime {
  state: "not_open" | "open" | "paused" | "locked";
  until: Date | null;
}

export interface LessonTimes {
  startTime: string;
  endTime: string;
}

function at(date: Date, time: string): Date {
  const [hour, minute] = normalizeHHMM(time).split(":").map(Number);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute);
}

const addMinutes = (time: Date, minutes: number) => new Date(time.getTime() + minutes * 60_000);

/** Hai lượt theo giờ buổi học; ca ngắn làm hai lượt chạm nhau thì mở liền một mạch. */
export function lessonWindows(date: Date, { startTime, endTime }: LessonTimes, rules: MarkingRules): MarkingWindow[] {
  const start = at(date, startTime);
  const end = at(date, endTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
  const first = { opensAt: start, closesAt: addMinutes(start, rules.firstWindowMinutes) };
  const second = {
    opensAt: addMinutes(end, -rules.reopenBeforeEndMinutes),
    closesAt: addMinutes(end, rules.closeAfterEndMinutes),
  };
  return second.opensAt <= first.closesAt
    ? [{ opensAt: start, closesAt: first.closesAt > second.closesAt ? first.closesAt : second.closesAt }]
    : [first, second];
}

/** Giờ sai nên không có lượt nào thì coi như chưa mở. */
export function markingTime(windows: readonly MarkingWindow[], now: Date): MarkingTime {
  const current = windows.find(({ closesAt }) => now < closesAt);
  if (!current) {
    const last = windows.at(-1);
    return last ? { state: "locked", until: last.closesAt } : { state: "not_open", until: null };
  }
  if (now >= current.opensAt) return { state: "open", until: current.closesAt };
  return { state: current === windows[0] ? "not_open" : "paused", until: current.opensAt };
}

export const hasStarted = (date: Date, startTime: string, now: Date = new Date()) => now >= at(date, startTime);
export const hasEnded = (date: Date, endTime: string, now: Date = new Date()) => now >= at(date, endTime);
