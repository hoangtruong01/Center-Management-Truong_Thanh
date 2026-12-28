import { defaultFetchers, normalizeRecords, parseStats } from "@/lib/attendance/history";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { getWeekRange } from "@/lib/schedule/constants";
import { useLoad } from "./use-load";
import { vnClock } from "./vn-clock";

/** Attendance rate of the signed-in student, or of the parent's child. */
export const useAttendanceRate = (ownerId: string | undefined, childId?: string) =>
  useLoad(ownerId, async () => parseStats(await defaultFetchers.stats(childId)));

/** No lesson marked yet: "—", never 0%. */
export const rateText = (stats: ReturnType<typeof parseStats>) => (stats?.total ? `${stats.rate}%` : "—");

/** Records of this week, dates on the Vietnam clock. */
export function useWeekRecords(ownerId: string | undefined, now: Date) {
  const range = getWeekRange(now);
  const from = localDateKey(new Date(range.startDate));
  const to = localDateKey(new Date(range.endDate));
  return useLoad(ownerId && `${ownerId}|${from}`, async () =>
    normalizeRecords(await defaultFetchers.records(undefined, { from, to })).map(({ date, status }) => ({
      date: vnClock(date),
      status,
    })),
  );
}
