/**
 * Students of the attendance sheet, with what is already saved for the lesson.
 * - Own class: the class's students + GET /attendance/by-class-date.
 * - Substitute lesson: GET /attendance/session/:id/students. The class itself
 *   is closed to a substitute teacher; the server gives name and code only.
 */
import api, { isNetworkError } from "@/lib/api";
import { isAutoRecord } from "@/lib/attendance/auto";
import { toLocalNoonISO } from "@/lib/date";
import { friendlyError } from "@/lib/errors";
import { withLeave, type RowLeave } from "@/lib/leave/attendance";
import { recordsOfRow } from "@/lib/schedule/match-slots";

export interface SheetRow {
  studentId: string;
  name: string;
  email: string;
  /** Student code, shown instead of the email (substitute lesson). */
  code?: string;
  status: "present" | "absent" | "late" | "excused" | null;
  /** The server's automatic absence (display only, never sent). */
  auto?: boolean;
  /** Leave request for this lesson, waiting or approved. */
  leave?: RowLeave;
}

interface Row {
  classId: string;
  sessionId?: string;
  sessionStatus?: string;
}

/** `dayRows`: the teacher's lessons of that day, to keep only this lesson's records. */
export async function classSheetRows(
  students: { _id: string; name?: string; fullName?: string; email: string }[],
  row: Row,
  date: Date,
  dayRows: Row[],
): Promise<SheetRow[]> {
  const rows: SheetRow[] = students.map((s) => ({
    studentId: s._id,
    name: s.fullName || s.name || "Học sinh",
    email: s.email,
    status: null,
  }));
  try {
    const { data } = await api.get("/attendance/by-class-date", {
      params: { classId: row.classId, date: toLocalNoonISO(date) },
    });
    // Only this lesson's records: the class can have another one that day
    const saved = recordsOfRow(data || [], row, dayRows);
    return rows.map((r) => {
      const record = saved.find((x: any) => (x.studentId?._id ?? x.studentId) === r.studentId);
      // Absence filled in by the server: labelled so the teacher can check it
      return record ? { ...r, status: record.status, auto: isAutoRecord(record) } : r;
    });
  } catch {
    // No saved attendance yet, or no network: start from the blank list
    return rows;
  }
}

/** Lists of the lessons to teach today, for a classroom without network. In memory only. */
const kept = new Map<string, SheetRow[]>();
export const clearKeptSheets = () => kept.clear();

export async function sessionSheetRows(sessionId: string): Promise<SheetRow[]> {
  try {
    const { data } = await api.get(`/attendance/session/${sessionId}/students`);
    const rows: SheetRow[] = (data?.students ?? []).map((s: any) =>
      withLeave<SheetRow>(
        {
          studentId: String(s._id),
          name: s.name || "Học sinh",
          email: "",
          code: s.studentCode || undefined,
          status: s.status ?? null,
          auto: isAutoRecord(s),
        },
        s.leave,
      ),
    );
    kept.set(sessionId, rows);
    return rows;
  } catch (error) {
    const saved = isNetworkError(error) ? kept.get(sessionId) : undefined;
    if (saved) return saved;
    throw error;
  }
}

/** Ahead of the lesson, in the background; what fails is asked again when the sheet opens. */
export const keepSheets = (sessionIds: string[]) =>
  Promise.allSettled(sessionIds.map((id) => sessionSheetRows(id)));

export const sheetErrorMessage = (error: any): string =>
  error?.response?.status === 404
    ? "Buổi này không còn được gán cho bạn. Kéo màn hình xuống để tải lại lịch."
    : friendlyError(error, "Không tải được danh sách học sinh của buổi này.");
