/** Đơn xin nghỉ học (ATT-01). Chỉ phụ huynh gửi, học sinh chỉ xem; giáo viên của lớp và quản trị duyệt. */
import api, { apiErrorCode } from "@/lib/api";

export type LeaveReason = "sick" | "family" | "other";
export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled";

/** Một buổi học của con, theo GET /leave-requests/lessons. */
export interface LeaveLesson {
  classId: string;
  className: string;
  startTime: string;
  endTime: string;
  /** null với buổi theo lịch cố định, chưa có bản ghi. */
  sessionId: string | null;
  canRequest: boolean;
  blockedReason: "TOO_LATE" | "CANCELLED" | "HAS_REQUEST" | "NOT_APPROVED" | null;
  leave: { requestId: string; status: Exclude<LeaveStatus, "cancelled">; reason: LeaveReason } | null;
}

interface Named {
  _id: string;
  name: string;
}

export interface LeaveRequest {
  _id: string;
  status: LeaveStatus;
  student: Named | null;
  class: Named | null;
  teacher: Named | null;
  lessons: { startTime: string; endTime: string; state: "active" | "cancelled" | "moved" }[];
  reason: LeaveReason;
  /** Ghi chú, ảnh và lý do từ chối: học sinh không nhận được. */
  note: string | null;
  images: { _id: string; fileName: string }[];
  createdAt: string;
  reviewedBy: (Named & { role: string }) | null;
  reviewedAt: string | null;
  rejectReason: string | null;
  canCancel: boolean;
}

export const LEAVE_IMAGES_MAX = 3;
export const LEAVE_NOTE_MAX = 500;
/** Từ buổi đầu tới buổi cuối của một lần gửi, tính cả hai ngày. */
export const LEAVE_DAYS_MAX = 14;

/** Lịch trên màn hình đã cũ: tải lại rồi chọn lại. */
const STALE = new Set(["LEAVE_TOO_LATE", "LEAVE_LESSON_UNAVAILABLE", "LEAVE_DUPLICATE"]);
export const isStaleLesson = (error: unknown) => STALE.has(apiErrorCode(error) ?? "");

/** `from`, `to`: YYYY-MM-DD, tính cả hai ngày. */
export async function fetchLeaveLessons(studentId: string, from: string, to: string) {
  const { data } = await api.get<LeaveLesson[]>("/leave-requests/lessons", {
    params: { studentId, from, to },
  });
  return data;
}

/** Server tạo mỗi lớp một đơn: tất cả hoặc không đơn nào. */
export async function sendLeave(body: {
  studentId: string;
  lessons: LeaveLesson[];
  reason: LeaveReason;
  note: string;
  imageIds: string[];
}) {
  await api.post("/leave-requests", {
    studentId: body.studentId,
    lessons: body.lessons.map(({ classId, startTime, sessionId }) => ({
      classId,
      startTime,
      sessionId: sessionId ?? undefined,
    })),
    reason: body.reason,
    note: body.note.trim() || undefined,
    imageIds: body.imageIds,
  });
}

export const cancelLeave = (id: string) => api.post(`/leave-requests/${id}/cancel`);

export async function uploadLeaveImage(file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  const { data } = await api.post<{ _id: string }>("/leave-requests/images", form, {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: 120_000,
  });
  return data._id;
}

/** Bỏ ảnh đã tải lên mà chưa gửi. Không bỏ được thì server tự dọn sau một ngày. */
export const dropLeaveImage = (id: string) =>
  api.delete(`/leave-requests/images/${id}`).catch(() => undefined);
