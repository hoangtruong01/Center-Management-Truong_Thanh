/**
 * Lessons whose attendance the teacher cannot change now (ATT-02, ATT-06),
 * and the choices that were not saved because of it.
 */
import api from "@/lib/api";
import type { SheetRow } from "@/lib/attendance/sheet-rows";
import { statusWith } from "@/lib/leave/attendance";
import { localDateKey, normalizeHHMM } from "@/lib/schedule/cancelled-slots";
import { readMarking, type Marking } from "./marking-time";

/** null: unknown (older server, no network), the app then counts the time itself. */
export const sessionMarking = (sessionId: string): Promise<Marking | null> =>
  api.get(`/attendance/session/${sessionId}/students`).then(({ data }) => readMarking(data), () => null);

/** Same for a weekly slot without a session yet. Asked when its sheet opens, never for a whole week. */
export const slotMarking = (slot: { classId: string; startTime: string }, day: Date): Promise<Marking | null> =>
  api
    .get("/attendance/marking", {
      params: { classId: slot.classId, date: localDateKey(day), startTime: normalizeHHMM(slot.startTime) },
    })
    .then(({ data }) => readMarking(data), () => null);

type Choice = { studentId: string; status: SheetRow["status"] };

/** Saved rows with, beside them, what the teacher had chosen and the server did not take. */
export const withUnsaved = (saved: SheetRow[], choices: Choice[]): SheetRow[] =>
  saved.map((row) => {
    const chosen = choices.find((c) => c.studentId === row.studentId)?.status;
    const unsaved = chosen && statusWith(chosen, row.leave);
    return unsaved && unsaved !== row.status ? { ...row, unsaved } : row;
  });

interface Kept {
  records: Choice[];
  note?: string;
  failedMessage?: string;
}

/** What is on screen is already on the phone, waiting to be sent. */
export const isKept = (pending: Kept | undefined, rows: SheetRow[], note: string): boolean =>
  !!pending &&
  !pending.failedMessage &&
  (pending.note ?? "") === note &&
  rows.every((r) => !r.status || pending.records.some((c) => c.studentId === r.studentId && c.status === r.status));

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
