/**
 * Trạng thái điểm danh hiển thị cho một ô lịch cố định (lớp + ngày + giờ) trên dashboard HS/PH.
 *
 * Nguyên tắc: KHÔNG tự suy ra "vắng" ở client. BE đã tự đánh vắng cho buổi đã duyệt
 * sau khi kết thúc (cron), nên chỉ hiện "Vắng" khi có bản ghi absent thật.
 * - Buổi bị huỷ (admin cho nghỉ) → "cancelled" (hiện "Nghỉ").
 * - Buổi chờ duyệt, hoặc ngày không có buổi thật và không có bản ghi → null (không hiện trạng thái).
 */

export type AttendanceMark = "present" | "absent" | "late" | "excused";
export type OccurrenceAttendance = AttendanceMark | "cancelled" | null;

type IdRef = string | { _id?: string } | null | undefined;

export interface OccurrenceSession {
  _id: string;
  classId?: IdRef;
  startTime: string;
  status?: string;
}

export interface OccurrenceRecord {
  status?: string;
  sessionId?: IdRef | { _id?: string; startTime?: string; classId?: IdRef };
}

const MARKS: readonly string[] = ["present", "absent", "late", "excused"];

const idOf = (ref: IdRef): string | undefined =>
  typeof ref === "string" ? ref : ref?._id;

const sameLocalDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** Trạng thái điểm danh của một ô lịch, xem quy tắc ở đầu file. */
export function occurrenceAttendance(input: {
  session?: OccurrenceSession | null;
  records: readonly OccurrenceRecord[] | undefined;
  classId: string;
  day: Date;
}): OccurrenceAttendance {
  const { session, records = [], classId, day } = input;

  if (session?.status === "cancelled") return "cancelled";
  if (session?.status === "pending") return null;

  const record = session
    ? records.find((r) => idOf(r.sessionId as IdRef) === session._id)
    : records.find((r) => {
        const s = r.sessionId;
        if (!s || typeof s === "string" || !("startTime" in s) || !s.startTime) {
          return false;
        }
        const start = new Date(s.startTime);
        return idOf(s.classId) === classId && sameLocalDay(start, day);
      });

  return record?.status && MARKS.includes(record.status)
    ? (record.status as AttendanceMark)
    : null;
}
