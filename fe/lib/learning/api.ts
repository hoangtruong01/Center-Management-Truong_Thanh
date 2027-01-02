/**
 * Học phí khi vào, rời lớp (FIN-05) và trạng thái học (ACC-06).
 * Hợp đồng: docs/backlog/hop-dong-hoc-phi-bao-luu-bien-lai.md. Dùng chung cho admin, phụ huynh, học sinh.
 */
import api from "@/lib/api";

// ---------- Vào lớp ----------

/** Cách thu tháng đang học khi em vào lớp giữa kỳ. Lớp chưa đặt thì coi là `full`. */
export type MidTermFeePolicy = "full" | "by_remaining_sessions" | "none";

export interface FeePreviewCharge {
  classPaymentRequestId: string;
  title: string;
  /** "2027-01"; khoản thu không theo tháng thì trống. */
  periodKey?: string | null;
  dueDate?: string | null;
  /** Hạn của lớp đã qua nên hạn của em lùi lại. */
  dueDateShifted?: boolean;
  remainingSessions?: number | null;
  totalSessions?: number | null;
  baseAmount: number;
  discountAmount: number;
  finalAmount: number;
  /** Không tạo khoản này cho em. */
  skipped?: boolean;
}

export interface FeePreview {
  policy: MidTermFeePolicy;
  classPolicy: MidTermFeePolicy;
  total: number;
  charges: FeePreviewCharge[];
}

export interface FeeResult {
  createdCount: number;
  total: number;
}

// ---------- Rời lớp ----------

export type ChargeAction = "keep" | "by_sessions" | "cancel";
export type LeaveReason = "moved" | "schedule" | "fee" | "dissatisfied" | "other";

export interface UnpaidCharge {
  studentPaymentRequestId: string;
  title: string;
  periodKey?: string | null;
  dueDate?: string | null;
  overdue?: boolean;
  finalAmount: number;
  /** Số buổi đã diễn ra, không phải số buổi em có mặt. */
  heldSessions?: number | null;
  totalSessions?: number | null;
  allowedActions: ChargeAction[];
  defaultAction: ChargeAction;
  amounts: Partial<Record<ChargeAction, number>>;
  /** Có giá trị khi khoản này đang giữ việc rời lớp lại, vd. chờ xác nhận tiền mặt. */
  blockedReason?: string | null;
}

export interface ClassLeavePreview {
  blocked: boolean;
  unpaid: UnpaidCharge[];
  remainingTotal: number;
}

export interface UserLeavePreview {
  blocked: boolean;
  classes: { classId: string; className: string; unpaid: UnpaidCharge[] }[];
  remainingTotal: number;
}

export interface ChargeChoice {
  studentPaymentRequestId: string;
  action: ChargeAction;
  /** Số đang phải đóng admin nhìn thấy, không phải số sau khi chọn. Lệch thì máy chủ trả CHARGE_CHANGED. */
  expectedAmount: number;
}

// ---------- Trạng thái học ----------

/** Tách với `status` của tài khoản: em đã nghỉ vẫn đăng nhập được. Không có thì coi là `active`. */
export type LearningStatus = "active" | "paused" | "left" | "graduated";

export interface LearningState {
  learningStatus?: LearningStatus;
  learningStatusAt?: string | null;
  expectedReturnAt?: string | null;
}

export interface LearningEvent {
  type: "joined" | "left_class" | "status";
  at: string;
  classId?: string;
  className?: string;
  joinedAt?: string | null;
  status?: LearningStatus;
  expectedReturnAt?: string | null;
  /** Chỉ admin nhận `reason` và `note`. */
  reason?: LeaveReason;
  note?: string;
}

export interface PastClass {
  enrollmentId: string;
  classId: string;
  className: string;
  subject?: string | null;
  joinedAt?: string | null;
  leftAt: string;
}

export interface PastClassDetail extends Omit<PastClass, "enrollmentId" | "classId"> {
  attendance: { present: number; total: number };
  averageGrade: number | null;
  grades: { title: string; date: string; score: number; maxScore: number }[];
}

// ---------- Gọi API (admin) ----------

const studentOfClass = (classId: string, studentId: string) => `/classes/${classId}/students/${studentId}`;

export const feePreviewPath = (classId: string, studentId: string) =>
  `${studentOfClass(classId, studentId)}/fee-preview`;
export const classLeavePath = (classId: string, studentId: string) =>
  `${studentOfClass(classId, studentId)}/leave-preview`;
export const userLeavePath = (userId: string) => `/users/${userId}/leave-preview`;
export const learningHistoryPath = (userId: string) => `/users/${userId}/learning-history`;

/** Không có `feePolicy` khi máy chủ chưa hỗ trợ: máy chủ cũ từ chối trường lạ. */
export async function addToClass(classId: string, studentId: string, feePolicy?: MidTermFeePolicy) {
  const { data } = await api.post<{ feeResult?: FeeResult }>(`/classes/${classId}/students`, {
    studentId,
    ...(feePolicy && { feePolicy }),
  });
  return data?.feeResult;
}

export interface LeaveClassInput {
  leftAt: string;
  reason: LeaveReason;
  note?: string;
  charges: ChargeChoice[];
}

export const leaveClass = (classId: string, studentId: string, input: LeaveClassInput) =>
  api.post(`${studentOfClass(classId, studentId)}/leave`, input);

/** Máy chủ cũ chưa có bước xem trước và lý do. */
export const removeFromClass = (classId: string, studentId: string) =>
  api.delete(studentOfClass(classId, studentId));

export interface LearningStatusInput {
  status: LearningStatus;
  effectiveAt: string;
  expectedReturnAt?: string;
  reason?: LeaveReason;
  note?: string;
  charges?: ChargeChoice[];
}

export const changeLearningStatus = (userId: string, input: LearningStatusInput) =>
  api.patch(`/users/${userId}/learning-status`, input);
