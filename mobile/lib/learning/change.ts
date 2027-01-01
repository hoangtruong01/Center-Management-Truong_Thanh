import api from "@/lib/api";
import { errorCode, friendlyError } from "@/lib/errors";
import type { LearningStatus } from "./types";

/** Leaving classes and what becomes of the unpaid fees (FIN-05), when the learning status changes (ACC-06). */
export type ChargeAction = "keep" | "by_sessions" | "cancel";

export const ACTION_TEXT: Record<ChargeAction, string> = { keep: "Giữ nguyên", by_sessions: "Theo buổi đã học", cancel: "Huỷ" };

export interface UnpaidCharge {
  studentPaymentRequestId: string;
  title: string;
  dueDate?: string;
  overdue?: boolean;
  finalAmount: number;
  heldSessions?: number;
  totalSessions?: number;
  allowedActions: ChargeAction[];
  defaultAction: ChargeAction;
  amounts: Partial<Record<ChargeAction, number>>;
  blockedReason?: string | null;
}

export interface LeavePreview {
  blocked: boolean;
  classes: { classId: string; className: string; unpaid: UnpaidCharge[] }[];
  remainingTotal: number;
}

export type Choices = Record<string, ChargeAction>;

export const REASONS = [
  { value: "moved", label: "Chuyển nhà hoặc chuyển trường" },
  { value: "schedule", label: "Trùng lịch học chính khoá" },
  { value: "fee", label: "Học phí" },
  { value: "dissatisfied", label: "Chưa hài lòng về lớp" },
  { value: "other", label: "Lý do khác" },
];

export const reasonText = (reason?: string): string => REASONS.find((r) => r.value === reason)?.label ?? "";

/** In the history: "Lý do khác" says nothing when the note says it. */
export function whyText({ reason, note }: { reason?: string | null; note?: string | null }): string {
  const words = note?.trim();
  if (reason === "other" && words) return `Lý do: ${words}`;
  return [reasonText(reason ?? undefined) && `Lý do: ${reasonText(reason ?? undefined)}`, words].filter(Boolean).join(" · ");
}

export const unpaidOf = (preview: LeavePreview): UnpaidCharge[] => preview.classes.flatMap((c) => c.unpaid);

/** What was chosen, as long as the server still allows it; else the server's own choice. */
export const actionOf = (charge: UnpaidCharge, choices: Choices): ChargeAction => {
  const chosen = choices[charge.studentPaymentRequestId];
  return chosen && charge.allowedActions.includes(chosen) ? chosen : charge.defaultAction;
};

export const amountOf = (charge: UnpaidCharge, action: ChargeAction): number =>
  charge.amounts[action] ?? (action === "cancel" ? 0 : charge.finalAmount);

/** Left to pay with the choices on screen. */
export const leftToPay = (preview: LeavePreview, choices: Choices): number =>
  unpaidOf(preview).reduce((sum, c) => sum + amountOf(c, actionOf(c, choices)), 0);

export interface ChangeForm {
  status: Exclude<LearningStatus, "active">;
  /** yyyy-mm-dd */
  from: string;
  back: string;
  reason: string;
  note: string;
}

export type FormErrors = Partial<Record<"from" | "back" | "reason" | "note", string>>;

export function checkForm(form: ChangeForm, today: string): FormErrors {
  const errors: FormErrors = {};
  if (form.from > today) errors.from = "Ngày bắt đầu không được ở tương lai.";
  if (form.status === "paused") {
    if (!form.back) errors.back = "Chọn ngày hẹn quay lại.";
    else if (form.back <= form.from) errors.back = "Ngày hẹn quay lại phải sau ngày bảo lưu.";
  }
  if (form.status !== "graduated") {
    if (!form.reason) errors.reason = "Chọn lý do.";
    else if (form.reason === "other" && form.note.trim().length < 5) errors.note = "Ghi rõ lý do, ít nhất 5 ký tự.";
  }
  return errors;
}

/** Body of PATCH /users/:id/learning-status */
export function changeBody(form: ChangeForm, preview: LeavePreview, choices: Choices) {
  const asks = form.status !== "graduated";
  return {
    status: form.status,
    effectiveAt: form.from,
    ...(form.status === "paused" && { expectedReturnAt: form.back }),
    ...(asks && { reason: form.reason }),
    ...(asks && form.note.trim() && { note: form.note.trim() }),
    charges: unpaidOf(preview).map((c) => ({
      studentPaymentRequestId: c.studentPaymentRequestId,
      action: actionOf(c, choices),
      // What is owed now, not what will be left: the server refuses when it is no longer so
      expectedAmount: c.finalAmount,
    })),
  };
}

/** `dateProblem`: the day cannot be used, e.g. before the student joined; asking again would not help. */
export async function fetchLeavePreview(userId: string, leftAt: string): Promise<{ preview: LeavePreview | null; dateProblem?: string }> {
  try {
    return { preview: (await api.get<LeavePreview>(`/users/${userId}/leave-preview`, { params: { leftAt } })).data };
  } catch (error) {
    if (errorCode(error) === "LEAVE_DATE_INVALID") return { preview: null, dateProblem: changeProblem(error) };
    throw error;
  }
}

export const changeLearning = (userId: string, body: object) => api.patch(`/users/${userId}/learning-status`, body);

export const CASH_PENDING = "Có khoản đang chờ xác nhận tiền mặt. Vào mục Thanh toán xử lý khoản đó trước, rồi quay lại đây.";

export function changeProblem(error: unknown): string {
  const code = errorCode(error);
  if (code === "CHARGE_CHANGED") return "Học phí của em vừa thay đổi. Hãy xem lại số tiền rồi xác nhận lần nữa.";
  if (code === "CHARGE_CASH_PENDING") return CASH_PENDING;
  if (code === "CHARGE_ACTION_INVALID") return "Cách xử lý vừa chọn không còn dùng được cho khoản này. Hãy xem lại các khoản rồi xác nhận lần nữa.";
  if (code === "STUDENT_NOT_IN_CLASS") return "Em không còn trong lớp này. Danh sách lớp đã tải lại, hãy xem rồi xác nhận lần nữa.";
  if (code === "LEAVE_DATE_INVALID") return friendlyError(error, "Ngày này không dùng được. Hãy chọn ngày khác.");
  return friendlyError(error, "Chưa đổi được trạng thái học. Vui lòng thử lại.");
}

/** "2027-01-31" and 1 month → "2027-02-28" */
export function monthsLater(ymd: string, months: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}
