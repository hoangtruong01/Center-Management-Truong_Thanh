/** So lịch cố định cũ và mới của lớp, và ghi thành chữ cho hộp xác nhận (NTF-21). */
import { normalizeHHMM } from "@/lib/schedule/cancelled-slots";
import type { ClassSchedule } from "@/lib/stores/classes-store";

const DAYS = ["chủ nhật", "thứ hai", "thứ ba", "thứ tư", "thứ năm", "thứ sáu", "thứ bảy"];

/** Thứ hai đứng đầu, chủ nhật cuối. */
const order = (day: number) => (day + 6) % 7;

const sorted = (slots: readonly ClassSchedule[]) =>
  slots
    .map(({ dayOfWeek, startTime, endTime, room }) => ({
      day: Number(dayOfWeek),
      start: normalizeHHMM(startTime),
      end: normalizeHHMM(endTime),
      room: room?.trim() ?? "",
    }))
    .sort((a, b) => order(a.day) - order(b.day) || a.start.localeCompare(b.start));

/** Đổi thứ tự các buổi trong form thì không tính là đổi lịch. */
export const isSameSchedule = (a: readonly ClassSchedule[], b: readonly ClassSchedule[]) =>
  JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/** "Thứ ba, thứ năm 18:00 đến 19:30; chủ nhật 08:00 đến 09:30" */
export function scheduleText(slots: readonly ClassSchedule[]): string {
  const byTime = new Map<string, string[]>();
  for (const { day, start, end } of sorted(slots)) {
    const time = `${start} đến ${end}`;
    byTime.set(time, [...(byTime.get(time) ?? []), DAYS[day] ?? ""]);
  }
  const text = [...byTime].map(([time, days]) => `${days.join(", ")} ${time}`).join("; ");
  return text ? text[0].toUpperCase() + text.slice(1) : "Chưa có lịch";
}

export const roomsText = (slots: readonly ClassSchedule[]) =>
  [...new Set(sorted(slots).map(({ room }) => room))].filter(Boolean).join(", ");
