import type { TagTone } from "@/lib/overview/lessons";
import type {
  ChargeAction,
  ChargeChoice,
  LearningEvent,
  LearningStatus,
  LeaveReason,
  MidTermFeePolicy,
  UnpaidCharge,
} from "@/lib/learning/api";

export const POLICIES: { value: MidTermFeePolicy; label: string; detail: string }[] = [
  { value: "full", label: "Thu đủ", detail: "Vào lúc nào trong tháng cũng thu đủ học phí tháng đó." },
  {
    value: "by_remaining_sessions",
    label: "Theo số buổi còn lại",
    detail: "Chỉ thu cho các buổi còn lại trong tháng, làm tròn xuống nghìn đồng.",
  },
  {
    value: "none",
    label: "Không thu kỳ này",
    detail: "Tháng đang học không thu, tháng sau thu bình thường.",
  },
];

export const LEARNING_STATUSES: LearningStatus[] = ["active", "paused", "left", "graduated"];

export const LEARNING_LOOK: Record<LearningStatus, { label: string; tone: TagTone }> = {
  active: { label: "Đang học", tone: "green" },
  paused: { label: "Bảo lưu", tone: "amber" },
  left: { label: "Đã nghỉ", tone: "gray" },
  graduated: { label: "Hoàn thành", tone: "violet" },
};

export const isLearningStatus = (value: string): value is LearningStatus =>
  LEARNING_STATUSES.some((status) => status === value);

export const LEAVE_REASONS: { value: LeaveReason; label: string }[] = [
  { value: "moved", label: "Chuyển nhà hoặc chuyển trường" },
  { value: "schedule", label: "Trùng lịch học chính khoá" },
  { value: "fee", label: "Học phí" },
  { value: "dissatisfied", label: "Chưa hài lòng về lớp" },
  { value: "other", label: "Lý do khác" },
];

export const ACTION_LABEL: Record<ChargeAction, string> = {
  keep: "Giữ nguyên",
  by_sessions: "Theo buổi đã học",
  cancel: "Hủy",
};

export const NOTE_MIN = 5;

/** Câu báo khi lý do chưa đủ, hoặc rỗng. */
export function reasonError(reason: LeaveReason | "", note: string): string {
  if (!reason) return "Hãy chọn lý do.";
  if (reason === "other" && note.trim().length < NOTE_MIN) return `Hãy ghi rõ lý do, ít nhất ${NOTE_MIN} ký tự.`;
  return "";
}

/** "Chuyển nhà hoặc chuyển trường", "Lý do khác: đổi nguyện vọng". Trống khi không có. */
export function reasonText({ reason, note }: Pick<LearningEvent, "reason" | "note">): string {
  const label = LEAVE_REASONS.find(({ value }) => value === reason)?.label;
  if (reason === "other" && note) return note;
  return [label, note].filter(Boolean).join(". ");
}

// ---------- Khoản chưa đóng khi rời lớp ----------

/** Cách xử lý admin đã chọn, theo mã khoản. */
export type ChargeActions = Record<string, ChargeAction | undefined>;

/** Lựa chọn cũ không còn hợp lệ sau khi tải lại thì về mặc định. */
export function actionOf(charge: UnpaidCharge, chosen: ChargeActions): ChargeAction {
  const action = chosen[charge.studentPaymentRequestId];
  return action && charge.allowedActions.includes(action) ? action : charge.defaultAction;
}

export const amountOf = (charge: UnpaidCharge, action: ChargeAction): number =>
  action === "cancel" ? 0 : (charge.amounts[action] ?? charge.finalAmount);

export const remainingOf = (charges: UnpaidCharge[], chosen: ChargeActions): number =>
  charges.reduce((sum, charge) => sum + amountOf(charge, actionOf(charge, chosen)), 0);

export const choicesOf = (charges: UnpaidCharge[], chosen: ChargeActions): ChargeChoice[] =>
  charges.map((charge) => ({
    studentPaymentRequestId: charge.studentPaymentRequestId,
    action: actionOf(charge, chosen),
    expectedAmount: charge.finalAmount,
  }));
