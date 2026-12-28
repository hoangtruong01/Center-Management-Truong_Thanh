/**
 * Sessions of a student in one week. The home screen and the copy kept for
 * reading without network ask for the same weeks: each one is asked once.
 */
import { api } from "@/lib/api";
import { useNetworkStatus } from "@/lib/network-status";

type RawSession = Record<string, unknown>;
interface WeekRange {
  startDate: string;
  endDate: string;
}

const KEEP_MS = 30 * 60 * 1000;
const kept = new Map<string, { at: number; sessions: Promise<RawSession[]> }>();
export const clearStudentWeeks = () => kept.clear();

const listOf = (data: unknown): RawSession[] => (Array.isArray(data) ? data : []);

async function ask(studentId: string, { startDate, endDate }: WeekRange) {
  // /sessions/student leaves cancelled lessons out: same two requests as the schedule screen
  const [lessons, cancelled] = await Promise.all([
    api.get(`/sessions/student/${studentId}`, { params: { startDate, endDate } }),
    api.get("/sessions/schedule", { params: { startDate, endDate, status: "cancelled" } }),
  ]);
  return [...listOf(lessons.data), ...listOf(cancelled.data)];
}

/** `force`: pull to refresh. */
export function loadStudentWeek(studentId: string, range: WeekRange, force = false): Promise<RawSession[]> {
  const key = `${studentId}|${range.startDate}`;
  const had = kept.get(key);
  if (!force && had && Date.now() - had.at < KEEP_MS) return had.sessions;
  const sessions = ask(studentId, range);
  kept.set(key, { at: Date.now(), sessions });
  const drop = () => {
    if (kept.get(key)?.sessions === sessions) kept.delete(key);
  };
  // Without network the answer is the copy on the phone: ask again next time
  sessions.then(() => useNetworkStatus.getState().offline && drop(), drop);
  return sessions;
}
