import api from "@/lib/api";
import { formatTimeVN } from "@/lib/format/date";
import { normalizeHHMM } from "@/lib/schedule/cancelled-slots";
import type { LeaveReason } from "./api";
import { REASON_TEXT } from "./text";

/** Leave requests on the attendance sheet. */

export type MarkStatus = "present" | "absent" | "late" | "excused";

/** A substitute teacher only gets the approved ones, without request id and reason. */
export interface RowLeave {
  requestId: string | null;
  status: "pending" | "approved";
  reason: LeaveReason | null;
}

/** GET /leave-requests/for-attendance */
export interface DayLeave extends RowLeave {
  studentId: string;
  startTime: string;
  sessionId: string | null;
}

interface Row {
  studentId: string;
  name: string;
  status: MarkStatus | null;
  leave?: RowLeave;
}

/**
 * Requests of the class that day (YYYY-MM-DD). None on a server without them;
 * null when they could not be loaded.
 */
export async function fetchDayLeaves(classId: string, date: string): Promise<DayLeave[] | null> {
  try {
    const { data } = await api.get("/leave-requests/for-attendance", { params: { classId, date } });
    return Array.isArray(data) ? data : [];
  } catch (error: any) {
    return error?.response?.status === 404 ? [] : null;
  }
}

/** The server records an absence with an approved request as excused: shown that way at once. */
export const statusWith = <S extends MarkStatus | null>(status: S, leave?: RowLeave): S | "excused" =>
  status === "absent" && leave?.status === "approved" ? "excused" : status;

const toLeave = ({ requestId, status, reason }: RowLeave): RowLeave => ({ requestId, status, reason });

/** A student with an approved request and no mark yet starts as excused. */
export function withLeave<R extends Row>(row: R, leave?: RowLeave | null): R {
  const next = { ...row };
  delete next.leave;
  if (!leave) return next;
  const mine = toLeave(leave);
  return { ...next, leave: mine, status: mine.status === "approved" && !row.status ? "excused" : statusWith(row.status, mine) };
}

/** Requests put on the rows of one lesson; the class can have another lesson that day. */
export function withLeaves<R extends Row>(rows: R[], leaves: DayLeave[], lesson: { sessionId?: string; startTime: string }): R[] {
  const ofLesson = leaves.filter((l) =>
    l.sessionId && lesson.sessionId
      ? l.sessionId === lesson.sessionId
      : normalizeHHMM(formatTimeVN(l.startTime)) === normalizeHHMM(lesson.startTime),
  );
  return rows.map((r) => withLeave(r, ofLesson.find((l) => l.studentId === r.studentId)));
}

export function leaveLabel(leave: RowLeave): string {
  if (leave.status === "pending") return "Có đơn, chưa duyệt";
  return leave.reason && leave.reason !== "other" ? `Có phép: ${REASON_TEXT[leave.reason].toLowerCase()}` : "Có phép";
}

const waits = (r: Row) => r.leave?.status === "pending";

/** "Tất cả có mặt" leaves out marked students and those whose request waits for an answer. */
export const canFill = (r: Row): boolean => !r.status && !waits(r);
export const fillPresent = <R extends Row>(rows: R[]): R[] => rows.map((r) => (canFill(r) ? { ...r, status: "present" } : r));

const MAX_NAMES = 5;

/** Asked before saving while some students are not marked. */
export function unmarkedQuestion(rows: Row[]) {
  const unmarked = rows.filter((r) => !r.status);
  const waiting = unmarked.filter(waits).length;
  const names = unmarked.slice(0, MAX_NAMES).map((r) => `• ${r.name}${waits(r) ? " (đơn xin nghỉ chưa duyệt)" : ""}`);
  if (unmarked.length > MAX_NAMES) names.push(`… và ${unmarked.length - MAX_NAMES} em khác`);
  const canMark = unmarked.length > waiting;
  return {
    title: `Còn ${unmarked.length} học sinh chưa điểm danh`,
    text: [
      names.join("\n"),
      "",
      "Các em này sẽ không có điểm danh cho buổi học này nếu bạn lưu ngay.",
      ...(waiting && canMark ? ["Em có đơn chưa duyệt không được đánh dấu có mặt tự động."] : []),
    ].join("\n"),
    canMark,
  };
}

/** Said after saving when the server kept another status than the one sent. */
export function excusedText(rows: Row[], excusedIds: string[]): string {
  const names = rows.filter((r) => excusedIds.includes(r.studentId)).map((r) => r.name);
  if (!names.length) return "";
  return `${names.length > 2 ? `${names.length} em` : names.join(" và ")} có đơn đã duyệt nên được ghi có phép.`;
}
