import { localDateKey } from "@/lib/schedule/cancelled-slots";

const MARGIN_MINUTES = 15;

const toMinutes = (hhmm: string) => {
  const [hour, minute] = hhmm.split(":").map(Number);
  return hour * 60 + minute;
};

/** Đang trong giờ học của ngày đó, tính cả 15 phút trước và sau. Giờ dạng "HH:mm". */
export function isWithinClassTime(
  date: Date,
  startTime: string,
  endTime: string,
  now: Date = new Date(),
): boolean {
  if (localDateKey(now) !== localDateKey(date)) return false;
  const current = now.getHours() * 60 + now.getMinutes();
  return (
    current >= toMinutes(startTime) - MARGIN_MINUTES &&
    current <= toMinutes(endTime) + MARGIN_MINUTES
  );
}
