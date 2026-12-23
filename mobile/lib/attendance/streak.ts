import api from "@/lib/api";

/**
 * GET /attendance/streak (BE attendance.service getStreak).
 * Student: no studentId. Parent: studentId of the child.
 * Counts days that had a class (Vietnam time), "late" counts as present.
 */
export interface AttendanceStreak {
  currentStreak: number;
  bestStreak: number;
  totalPresent: number;
  totalSessions: number;
}

const isCount = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;

/** Returns null when the number can't be trusted (bad shape, error). */
export function parseStreak(data: any): AttendanceStreak | null {
  if (!data || !isCount(data.currentStreak) || !isCount(data.bestStreak)) return null;
  return {
    currentStreak: Math.floor(data.currentStreak),
    bestStreak: Math.floor(data.bestStreak),
    totalPresent: isCount(data.totalPresent) ? data.totalPresent : 0,
    totalSessions: isCount(data.totalSessions) ? data.totalSessions : 0,
  };
}

export async function fetchAttendanceStreak(
  studentId?: string,
): Promise<AttendanceStreak | null> {
  const res = await api.get("/attendance/streak", {
    params: studentId ? { studentId } : undefined,
  });
  return parseStreak(res.data);
}

/**
 * Line shown on the home card, or null to hide the card (no attendance yet,
 * or nothing to show).
 */
export function streakLine(s: AttendanceStreak | null): string | null {
  if (!s) return null;
  if (s.currentStreak > 0) return `Có mặt ${s.currentStreak} ngày học liên tiếp`;
  if (s.bestStreak > 0) return `Chuỗi đã ngắt · kỷ lục ${s.bestStreak} ngày học`;
  return null;
}
