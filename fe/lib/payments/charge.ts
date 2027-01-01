/**
 * FIN-04: admin sửa khoản thu của một học sinh.
 *   GET   /payment-requests/class/:id/students
 *   PATCH /payment-requests/student/:id { action, expectedAmount, reason, newAmount?, newDueDate? }
 */
import api from "@/lib/api";
import type { StudentPaymentRequest } from "@/lib/stores/payment-requests-store";

export type ChargeAction = "adjust" | "waive" | "unwaive" | "extend";

export interface ChargeAdjustment {
  action: ChargeAction;
  at: string;
  by?: { _id: string; name?: string } | string | null;
  /** Số tiền; với `extend` là hạn nộp, null nếu trước đó không có hạn. */
  from: number | string | null;
  to: number | string;
  reason: string;
}

export interface StudentCharge extends StudentPaymentRequest {
  /** Cũ trước. BE cũ chưa trả. */
  adjustments?: ChargeAdjustment[];
}

export interface ClassCharges {
  students: StudentCharge[];
}

export type ChargeChange = { expectedAmount: number; reason: string } & (
  | { action: "waive" | "unwaive" }
  | { action: "adjust"; newAmount: number }
  | { action: "extend"; newDueDate: string }
);

export const changeCharge = (id: string, change: ChargeChange) =>
  api.patch<{ charge: StudentCharge; cancelledPayments: number }>(`/payment-requests/student/${id}`, change);

/** Việc làm được với một khoản; khoản đã đóng hoặc đã huỷ thì không có việc nào. */
export function actionsOf({ status }: StudentCharge): ChargeAction[] {
  if (status === "waived") return ["unwaive"];
  return status === "pending" || status === "overdue" ? ["adjust", "waive", "extend"] : [];
}

const CONFLICT: Record<string, { title: string; note: string }> = {
  CHARGE_ALREADY_PAID: {
    title: "Gia đình vừa đóng khoản này",
    note: "Khoản đã đóng thì không sửa được. Quay lại danh sách để xem số mới.",
  },
  CHARGE_CANCELLED: {
    title: "Khoản này vừa bị hủy",
    note: "Khoản đã hủy thì không sửa được. Quay lại danh sách để xem số mới.",
  },
  CHARGE_PENDING_EXCEPTION: {
    title: "Khoản thu của lớp đang chờ duyệt ngoại lệ",
    note: "Duyệt hoặc từ chối trước rồi mới sửa từng em được.",
  },
};
const EDITED = {
  title: "Khoản này vừa được người khác sửa",
  note: "Quay lại danh sách để xem số mới rồi sửa lại nếu cần.",
};

/** 409: khoản đã khác lúc mở hộp, phải xem lại danh sách. Lỗi khác thì null, sửa rồi gửi lại được. */
export function conflictOf(error: unknown) {
  const res = (error as { response?: { status?: number; data?: { code?: string } } }).response;
  return res?.status === 409 ? (CONFLICT[res.data?.code ?? ""] ?? EDITED) : null;
}

const DAY_MS = 86_400_000;

/** "YYYY-MM-DD" theo giờ Việt Nam. */
export const vnDateKey = (time: string | number) =>
  new Date(new Date(time).getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

/** Số ngày đã qua hạn theo lịch Việt Nam; 0 là chưa quá hạn. */
export const daysLate = (dueDate: string, now = Date.now()) =>
  Math.max(Math.round((Date.parse(vnDateKey(now)) - Date.parse(vnDateKey(dueDate))) / DAY_MS), 0);

export const REASON_MIN = 5;
export const REASON_MAX = 500;
/** Mức thấp nhất của một khoản thu, như BE. */
export const AMOUNT_MIN = 1000;

export const vnd = (amount: number) => `${amount.toLocaleString("vi-VN")} đ`;

export function amountError(amount: number | null, { baseAmount, finalAmount }: StudentCharge): string {
  if (amount === null) return "Nhập số tiền mới.";
  if (amount === 0) return 'Không thu khoản này thì dùng "Miễn".';
  if (amount > baseAmount) {
    return `Không được cao hơn học phí gốc ${vnd(baseAmount)}. Cần thu thêm thì tạo khoản mới.`;
  }
  if (amount === finalAmount) return "Số tiền mới phải khác số hiện tại.";
  return amount < AMOUNT_MIN ? `Số tiền mới thấp nhất là ${vnd(AMOUNT_MIN)}.` : "";
}

export function dueDateError(key: string, { dueDate }: StudentCharge): string {
  if (!key) return "Chọn hạn đóng mới.";
  if (key < vnDateKey(Date.now())) return "Chọn từ hôm nay trở đi.";
  return dueDate && vnDateKey(dueDate) === key ? "Hạn mới phải khác hạn hiện tại." : "";
}
