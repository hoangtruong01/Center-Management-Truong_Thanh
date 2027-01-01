import { vnClock } from "@/lib/home/vn-clock";

/** First year with money data on the finance screen. */
const FIRST_YEAR = 2023;

/** The year it is in Vietnam, whatever the time zone of the phone. */
export const vnYear = (now: Date = new Date()): number => vnClock(now).getFullYear();

/** Years to choose from, this year first. */
export function financeYears(now: Date = new Date()): number[] {
  const last = Math.max(vnYear(now), FIRST_YEAR);
  return Array.from({ length: last - FIRST_YEAR + 1 }, (_, i) => last - i);
}
