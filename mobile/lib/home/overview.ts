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

export const formatRating = (rating: number | null | undefined) =>
  typeof rating === "number" && rating > 0 ? decimalText(rating, 1) : NO_VALUE;
