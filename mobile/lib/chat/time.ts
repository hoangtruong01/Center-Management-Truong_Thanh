import { DASH, formatDateVN, formatTimeVN, toDate } from "@/lib/format/date";
import { vnClock } from "@/lib/home/vn-clock";

const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const dayNumber = (clock: Date) => Date.UTC(clock.getFullYear(), clock.getMonth(), clock.getDate()) / 86_400_000;

/**
 * Time of a message, by the day in Vietnam: "22:05" today, "Hôm qua", "T2"
 * within a week, then "24/12", with the year once it is another year.
 */
export function messageTime(value: unknown, now: Date = new Date()): string {
  const sent = toDate(value);
  if (!sent) return DASH;
  const day = vnClock(sent);
  const today = vnClock(now);
  const days = dayNumber(today) - dayNumber(day);
  if (days <= 0) return formatTimeVN(sent);
  if (days === 1) return "Hôm qua";
  if (days < 7) return WEEKDAYS[day.getDay()];
  const full = formatDateVN(sent);
  return day.getFullYear() === today.getFullYear() ? full.slice(0, 5) : full;
}
