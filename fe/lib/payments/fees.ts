import type { ChildPaymentRequests, StudentPaymentRequest } from "@/lib/stores/payment-requests-store";

const DAY_MS = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** 0 giờ hôm nay theo giờ Việt Nam. */
const startOfTodayVn = (now: Date) =>
  Math.floor((now.getTime() + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS;

type Fee = Pick<StudentPaymentRequest, "status" | "dueDate" | "isOverdue">;

export const isUnpaid = (fee: Fee) => fee.status === "pending" || fee.status === "overdue";

/** BE trả sẵn `isOverdue`; BE cũ chưa có thì tính theo cùng quy tắc: đã qua hết ngày hạn nộp, giờ Việt Nam. */
export function isOverdue(fee: Fee, now = new Date()): boolean {
  if (fee.isOverdue !== undefined) return fee.isOverdue;
  if (!isUnpaid(fee) || !fee.dueDate) return false;
  return new Date(fee.dueDate).getTime() < startOfTodayVn(now);
}

/** "04/01/2027" theo giờ Việt Nam, luôn đủ hai chữ số. */
export const feeDate = (value: string) =>
  new Date(value).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  });

export const totalOf = (fees: StudentPaymentRequest[]) =>
  fees.reduce((sum, fee) => sum + fee.finalAmount, 0);

/** Khoản chưa đóng, hạn gần nhất trước, khoản không có hạn ở cuối. */
export function unpaidByDue(fees: StudentPaymentRequest[]) {
  const due = (fee: Fee) => (fee.dueDate ? new Date(fee.dueDate).getTime() : Infinity);
  return fees.filter(isUnpaid).sort((a, b) => (due(a) === due(b) ? 0 : due(a) - due(b)));
}

/** Khoản chưa đóng của một con hoặc của mọi con, hạn gần nhất trước. */
export const unpaidFees = (list: ChildPaymentRequests[], childId?: string | null) =>
  unpaidByDue(
    list.filter((c) => !childId || c.studentId === childId).flatMap((c) => c.requests),
  );

/** Một giao dịch trả cho những khoản nào: "Toán 10A · Học phí tháng 01/2027". Không thấy khoản thì trống. */
export function paidFor(requestIds: string[], fees: StudentPaymentRequest[]) {
  const paid = requestIds.flatMap((id) => fees.find((fee) => fee._id === id) ?? []);
  return { title: paid.map((fee) => `${fee.className} · ${fee.title}`).join("; "), student: paid[0]?.studentName };
}

/** Mở trang thanh toán với đúng con, có thể chọn sẵn một khoản. */
export const paymentUrl = (childId: string, requestId?: string) =>
  `/payment?${new URLSearchParams({ child: childId, ...(requestId ? { request: requestId } : {}) })}`;
