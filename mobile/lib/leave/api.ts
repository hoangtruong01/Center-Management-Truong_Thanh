import api from "@/lib/api";
import { errorCode, friendlyError } from "@/lib/errors";

/**
 * Leave requests (BE/src/leave-requests): the parent sends, the class teacher
 * or an admin answers. One request per class; a student only reads.
 */

export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled";
export type LeaveReason = "sick" | "family" | "other";

/** GET /leave-requests/lessons */
export interface LeaveLesson {
  classId: string;
  className: string;
  teacherName: string | null;
  startTime: string;
  endTime: string;
  sessionId: string | null;
  canRequest: boolean;
  blockedReason: "TOO_LATE" | "CANCELLED" | "HAS_REQUEST" | "NOT_APPROVED" | null;
  leave: { requestId: string; status: LeaveStatus; reason: LeaveReason } | null;
}

interface Named {
  _id: string;
  name: string;
}

export interface LeaveImage {
  _id: string;
  fileName: string;
  mimeType: string;
  size: number;
}

export interface LeaveRequest {
  _id: string;
  status: LeaveStatus;
  student: Named | null;
  class: Named | null;
  teacher: Named | null;
  /** `phone`: only given to teachers and admins. */
  sender?: (Named & { phone: string | null }) | null;
  lessons: { startTime: string; endTime: string; state: "active" | "cancelled" | "moved" }[];
  reason: LeaveReason;
  note: string | null;
  images: LeaveImage[];
  createdAt?: string;
  reviewedBy: (Named & { role: string }) | null;
  reviewedAt: string | null;
  rejectReason: string | null;
  canCancel: boolean;
  canReview: boolean;
}

export const LEAVE_IMAGES_MAX = 3;
export const LEAVE_NOTE_MAX = 500;
/** From the first to the last lesson of one sending, both days counted. */
export const LEAVE_DAYS_MAX = 14;

export const MSG_NOT_OPEN = "Trung tâm chưa mở xin nghỉ trên ứng dụng. Hãy liên hệ trung tâm để báo nghỉ.";

export const MSG_NOT_OPEN_STAFF = "Máy chủ chưa có phần xin nghỉ. Khi mở, đơn của phụ huynh sẽ hiện ở đây.";

/** The server does not have leave requests yet. */
export const isNotOpen = (error: any): boolean =>
  error?.response?.status === 404 && /^Cannot (GET|POST) /.test(String(error.response.data?.message ?? ""));

export const leaveError = (error: any, fallback: string): string =>
  isNotOpen(error) ? MSG_NOT_OPEN : friendlyError(error, fallback);

/** These say the timetable on screen is out of date. */
const STALE = new Set(["LEAVE_TOO_LATE", "LEAVE_LESSON_UNAVAILABLE", "LEAVE_DUPLICATE"]);
export const isStaleLesson = (error: any): boolean => STALE.has(errorCode(error) ?? "");

/** `from`, `to`: YYYY-MM-DD, both included, 45 days at most. */
export async function fetchLeaveLessons(studentId: string, from: string, to: string): Promise<LeaveLesson[]> {
  const { data } = await api.get("/leave-requests/lessons", { params: { studentId, from, to } });
  return Array.isArray(data) ? data : [];
}

export async function getLeavePage(params: Record<string, string | number>, notOpen = MSG_NOT_OPEN) {
  try {
    return (await api.get("/leave-requests", { params })).data;
  } catch (error) {
    throw isNotOpen(error) ? new Error(notOpen) : error;
  }
}

export const fetchLeave = async (id: string): Promise<LeaveRequest> => (await api.get(`/leave-requests/${id}`)).data;

export const cancelLeave = async (id: string): Promise<LeaveRequest> =>
  (await api.post(`/leave-requests/${id}/cancel`)).data;

/** Requests the teacher (own classes) or an admin has to answer. */
export const fetchPendingLeaves = async (): Promise<number> =>
  Number((await api.get("/leave-requests/pending-count")).data?.count) || 0;

export const approveLeave = async (id: string): Promise<LeaveRequest> =>
  (await api.post(`/leave-requests/${id}/approve`)).data;

export const rejectLeave = async (id: string, reason: string): Promise<LeaveRequest> =>
  (await api.post(`/leave-requests/${id}/reject`, { reason })).data;

/** Someone answered it first, or the parent cancelled it. */
export const isTakenLeave = (error: unknown): boolean => errorCode(error) === "LEAVE_ALREADY_PROCESSED";

export function takenText(error: any): string {
  const { status, reviewedByName } = error?.response?.data ?? {};
  if (status === "cancelled") return "Phụ huynh đã huỷ đơn này.";
  const did = status === "approved" ? "duyệt" : status === "rejected" ? "từ chối" : "xử lý";
  return `${reviewedByName || "Người khác"} đã ${did} đơn này.`;
}

export async function sendLeave(body: {
  studentId: string;
  lessons: LeaveLesson[];
  reason: LeaveReason;
  note: string;
  imageIds: string[];
}): Promise<LeaveRequest[]> {
  const note = body.note.trim();
  const { data } = await api.post("/leave-requests", {
    studentId: body.studentId,
    lessons: body.lessons.map(({ classId, startTime, sessionId }) => ({
      classId,
      startTime,
      ...(sessionId ? { sessionId } : {}),
    })),
    reason: body.reason,
    ...(note ? { note } : {}),
    ...(body.imageIds.length ? { imageIds: body.imageIds } : {}),
  });
  return Array.isArray(data?.requests) ? data.requests : [];
}
