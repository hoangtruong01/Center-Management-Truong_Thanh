/**
 * Real numbers for the Home overview strip (replaces the old hard-coded
 * "8.2", "Tốt", "45", "12", "4.8", "120", "15"). Unknown → "—", never a guess.
 */

import { decimalText } from "@/lib/format/numbers";

export const NO_VALUE = "—";

/** Same bands as the grade detail screen (app/grades/[id].tsx). */
export function gradeBand(avg: number | null | undefined): string | null {
  if (typeof avg !== "number" || !Number.isFinite(avg)) return null;
  if (avg >= 8) return "Giỏi";
  if (avg >= 6.5) return "Khá";
  if (avg >= 5) return "Trung bình";
  return "Yếu";
}

const idOf = (v: any): string | null => {
  if (!v) return null;
  if (typeof v === "object") return v._id ? String(v._id) : null;
  return String(v);
};

/** Distinct students across the given classes. */
export function countDistinctStudents(classes: Array<{ studentIds?: any[] }>): number {
  const ids = new Set<string>();
  for (const c of classes) {
    for (const s of c.studentIds ?? []) {
      const id = idOf(s);
      if (id) ids.add(id);
    }
  }
  return ids.size;
}

/** Distinct teachers in charge of the given classes. */
export function countDistinctTeachers(
  classes: Array<{ teacherId?: any; teacher?: any }>,
): number {
  const ids = new Set<string>();
  for (const c of classes) {
    const id = idOf(c.teacher) ?? idOf(c.teacherId);
    if (id) ids.add(id);
  }
  return ids.size;
}

/** Sessions starting in the current calendar month, cancelled ones excluded. */
export function countSessionsThisMonth(
  sessions: Array<{ startTime: string; status?: string }>,
  now = new Date(),
): number {
  return sessions.filter((s) => {
    if (s.status === "cancelled") return false;
    const d = new Date(s.startTime);
    return (
      !Number.isNaN(d.getTime()) &&
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth()
    );
  }).length;
}

/** Sessions already over (cancelled ones are not "taught"). */
export function countTaughtSessions(
  sessions: Array<{ endTime: string; status?: string }>,
  now = new Date(),
): number {
  return sessions.filter(
    (s) => s.status !== "cancelled" && new Date(s.endTime).getTime() < now.getTime(),
  ).length;
}

export const formatScore = (avg: number | null) =>
  typeof avg === "number" && Number.isFinite(avg) ? decimalText(avg, 1) : NO_VALUE;

export const formatRating = (rating: number | null | undefined) =>
  typeof rating === "number" && rating > 0 ? decimalText(rating, 1) : NO_VALUE;
