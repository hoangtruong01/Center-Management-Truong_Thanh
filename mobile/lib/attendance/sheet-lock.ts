/**
 * Lessons whose attendance can no longer be changed by the teacher (ATT-02),
 * and the choices that were not saved because of it.
 */
import api from "@/lib/api";
import type { SheetRow } from "@/lib/attendance/sheet-rows";
import { toDate } from "@/lib/format/date";
import { statusWith } from "@/lib/leave/attendance";
import { DEFAULT_EDIT_DAYS } from "./marking-time";

/** From GET /attendance/session/:id/students; null with a server that does not say. */
export interface SheetLock {
  locked: boolean;
  /** 00:00 in Vietnam of the first day it is closed. */
  lockedAt: Date | null;
}

export const readLock = (data: any): SheetLock | null =>
  typeof data?.locked === "boolean" ? { locked: data.locked, lockedAt: toDate(data.lockedAt) } : null;

/** null: unknown (older server, no network), the app then counts the days itself. */
export const sessionLock = (sessionId: string): Promise<SheetLock | null> =>
  api.get(`/attendance/session/${sessionId}/students`).then(({ data }) => readLock(data), () => null);

const two = (n: number) => String(n).padStart(2, "0");

/** "01/01/2027": the last day the teacher can change this lesson. */
export function lastEditDay(day: Date, lock: SheetLock | null, editDays = DEFAULT_EDIT_DAYS): string {
  if (lock?.lockedAt) {
    // Vietnam calendar, whatever the phone's time zone
    const [y, m, d] = new Date(lock.lockedAt.getTime() - 1 + 7 * 3600_000).toISOString().slice(0, 10).split("-");
    return `${d}/${m}/${y}`;
  }
  const last = new Date(day.getFullYear(), day.getMonth(), day.getDate() + editDays);
  return `${two(last.getDate())}/${two(last.getMonth() + 1)}/${last.getFullYear()}`;
}

type Choice = { studentId: string; status: SheetRow["status"] };

/** Saved rows with, beside them, what the teacher had chosen and the server did not take. */
export const withUnsaved = (saved: SheetRow[], choices: Choice[]): SheetRow[] =>
  saved.map((row) => {
    const chosen = choices.find((c) => c.studentId === row.studentId)?.status;
    const unsaved = chosen && statusWith(chosen, row.leave);
    return unsaved && unsaved !== row.status ? { ...row, unsaved } : row;
  });

/**
 * The teacher's choices on fresh rows. "Có phép" stays only for a student the
 * server still has as excused or whose request is approved; the others are
 * left to be marked again. `sure`: the requests could be loaded; without them
 * every choice stays and the server answers on saving.
 */
export const withChoices = (fresh: SheetRow[], choices: Choice[], sure = true): SheetRow[] =>
  fresh.map((row) => {
    const chosen = choices.find((c) => c.studentId === row.studentId)?.status;
    if (!chosen) return row;
    if (sure && chosen === "excused" && row.status !== "excused" && row.leave?.status !== "approved")
      return { ...row, status: null, auto: false };
    return { ...row, status: statusWith(chosen, row.leave), auto: false };
  });

/** Said when the server refuses "Có phép": who has to be marked again. */
export function excusedRefusedText(choices: Choice[], next: SheetRow[]): string | null {
  const names = next
    .filter((r) => !r.status && choices.some((c) => c.studentId === r.studentId && c.status === "excused"))
    .map((r) => r.name);
  if (!names.length) return null;
  const who = names.length > 3 ? `${names.length} em` : names.join(", ");
  return `${who} không có đơn xin nghỉ đã duyệt nên không ghi "Có phép" được. Hãy chọn lại cho ${names.length > 1 ? "các em này" : "em"} rồi lưu. Lựa chọn của các em khác vẫn giữ nguyên.`;
}
