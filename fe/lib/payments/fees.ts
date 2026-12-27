import type { ChildPaymentRequests, StudentPaymentRequest } from "@/lib/stores/payment-requests-store";

const DAY_MS = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** 0 giờ hôm nay theo giờ Việt Nam. */
const startOfTodayVn = (now: Date) =>
  Math.floor((now.getTime() + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS;

type Fee = Pick<StudentPaymentRequest, "status" | "dueDate">;

export const isUnpaid = (fee: Fee) => fee.status === "pending" || fee.status === "overdue";

/** Quá hạn khi đã qua hết ngày hạn nộp (giờ Việt Nam), cùng quy tắc với BE và app. */
export function isOverdue(fee: Fee, now = new Date()): boolean {
  if (!isUnpaid(fee) || !fee.dueDate) return false;
  return new Date(fee.dueDate).getTime() < startOfTodayVn(now);
}

export const totalOf = (fees: StudentPaymentRequest[]) =>
  fees.reduce((sum, fee) => sum + fee.finalAmount, 0);

/** Khoản chưa đóng của một con hoặc của mọi con, hạn gần nhất trước. */
export function unpaidFees(list: ChildPaymentRequests[], childId?: string | null) {
  const due = (fee: Fee) => (fee.dueDate ? new Date(fee.dueDate).getTime() : Infinity);
  return list
    .filter((c) => !childId || c.studentId === childId)
    .flatMap((c) => c.requests)
    .filter(isUnpaid)
    .sort((a, b) => (due(a) === due(b) ? 0 : due(a) - due(b)));
}

/** Mở trang thanh toán với đúng con, có thể chọn sẵn một khoản. */
export const paymentUrl = (childId: string, requestId?: string) =>
  `/payment?${new URLSearchParams({ child: childId, ...(requestId ? { request: requestId } : {}) })}`;
