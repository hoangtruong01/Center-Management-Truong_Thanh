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

const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/**
 * Buổi thật của lớp trong ngày `day`. Ưu tiên buổi có giờ bắt đầu trùng `startHHmm`
 * (lớp có 2 ca cùng ngày), không có thì lấy buổi bất kỳ của lớp trong ngày.
 */
export function findOccurrenceSession<T extends OccurrenceSession>(
  sessions: readonly T[] | undefined,
  classId: string,
  day: Date,
  startHHmm?: string,
): T | undefined {
  const sameDay = (sessions || []).filter((s) => {
    if (idOf(s.classId) !== classId) return false;
    const start = new Date(s.startTime);
    return !Number.isNaN(start.getTime()) && sameLocalDay(start, day);
  });
  if (startHHmm) {
    const exact = sameDay.find((s) => hhmm(new Date(s.startTime)) === startHHmm);
    if (exact) return exact;
  }
  return sameDay[0];
}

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
