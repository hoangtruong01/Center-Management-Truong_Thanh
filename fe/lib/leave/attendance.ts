/** Đơn xin nghỉ trên bảng điểm danh. */
import api from "@/lib/api";
import type { AttendanceMark, RosterStudent } from "@/lib/attendance/lesson-roster";
import type { LeaveReason } from "@/lib/leave/api";
import { REASON_TEXT } from "@/lib/leave/text";
import { vnClock } from "@/lib/overview/vn-clock";
import { normalizeHHMM } from "@/lib/schedule/cancelled-slots";
import { toHHMM } from "@/lib/schedule/match-slots";

/** GET /leave-requests/for-attendance. Giáo viên dạy thay chỉ nhận đơn đã duyệt, không có mã đơn và lý do. */
export interface DayLeave {
  studentId: string;
  requestId: string | null;
  status: "pending" | "approved";
  reason: LeaveReason | null;
  startTime: string;
  sessionId: string | null;
}

export interface AttendanceRow extends RosterStudent {
  leave?: DayLeave;
}

/** Đơn của một lớp trong một ngày (YYYY-MM-DD), kể cả buổi chưa có bản ghi. */
export async function fetchDayLeaves(classId: string, date: string): Promise<DayLeave[]> {
  const { data } = await api.get<DayLeave[]>("/leave-requests/for-attendance", {
    params: { classId, date },
  });
  return data;
}

/** Em có đơn đã duyệt: chưa đánh dấu hoặc bị ghi vắng thì là có phép, như server sẽ ghi. */
const statusWith = (status: AttendanceMark | null, leave: DayLeave | undefined) =>
  leave?.status === "approved" && (!status || status === "absent") ? "excused" : status;

/** Gắn đơn vào từng em của một buổi; trong ngày lớp có thể còn buổi khác. */
export function withLeaves(
  rows: RosterStudent[],
  leaves: DayLeave[],
  lesson: { sessionId?: string; startTime: string },
): AttendanceRow[] {
  const ofLesson = new Map(
    leaves
      .filter((l) =>
        l.sessionId && lesson.sessionId
          ? l.sessionId === lesson.sessionId
          : toHHMM(vnClock(l.startTime)) === normalizeHHMM(lesson.startTime),
      )
      .map((l) => [l.studentId, l]),
  );
  return rows.map((row) => {
    const leave = ofLesson.get(row.studentId);
    const status = statusWith(row.status, leave);
    return { ...row, leave, status, auto: row.auto && status === "absent" };
  });
}

export function leaveLabel({ status, reason }: Pick<DayLeave, "status" | "reason">): string {
  if (status === "pending") return "Có đơn, chưa duyệt";
  return reason && reason !== "other" ? `Có phép: ${REASON_TEXT[reason].toLowerCase()}` : "Có phép";
}

/** Báo sau khi lưu, khi server ghi có phép cho em vừa bị đánh vắng. */
export function excusedText(sent: RosterStudent[], saved: { studentId: string; status: string }[]): string {
  const excused = new Set(saved.filter((r) => r.status === "excused").map((r) => r.studentId));
  const names = sent.filter((r) => r.status === "absent" && excused.has(r.studentId)).map((r) => r.name);
  if (names.length === 0) return "";
  return `${names.length > 2 ? `${names.length} em` : names.join(" và ")} có đơn đã duyệt nên được ghi có phép.`;
}
