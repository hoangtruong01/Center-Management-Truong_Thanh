/**
 * Vietnam wall clock. The timetable helpers (matchDay…) read the hour and the
 * day with the phone's own getters; a date made here gives them the time in
 * Vietnam even when the phone is set to another time zone.
 */
import { getWeekRange } from "@/lib/schedule/constants";

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** The same moment, whose hours and day read as in Vietnam. */
export function vnClock(value: Date | string | number): Date {
  const d = new Date(new Date(value).getTime() + VN_OFFSET_MS);
  return new Date(
    d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(),
    d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds(),
  );
}

/** Back from the Vietnam clock to the real moment, for the server. */
export function fromVnClock(clock: Date): Date {
  return new Date(
    Date.UTC(
      clock.getFullYear(), clock.getMonth(), clock.getDate(),
      clock.getHours(), clock.getMinutes(), clock.getSeconds(), clock.getMilliseconds(),
    ) - VN_OFFSET_MS,
  );
}

export const addDays = (day: Date, n: number): Date =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate() + n);

/** Monday 0:00 to Sunday 23:59 in Vietnam; on a phone there, the same words as the schedule screen asks with. */
export function vnWeekRange(clock: Date): { startDate: string; endDate: string } {
  const { startDate, endDate } = getWeekRange(clock);
  return {
    startDate: fromVnClock(new Date(startDate)).toISOString(),
    endDate: fromVnClock(new Date(endDate)).toISOString(),
  };
}
