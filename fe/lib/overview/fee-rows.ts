import { feeDueLabel, type DueLabel } from "@/lib/overview/due";
import { vnClock } from "@/lib/overview/vn-clock";
import { money } from "@/lib/overview/text";
import { feeDate, isUnpaid, unpaidFees } from "@/lib/payments/fees";
import type { ChildPaymentRequests, StudentPaymentRequest } from "@/lib/stores/payment-requests-store";

const MAX_UNPAID = 3;
const MAX_PAID = 2;

const timeOf = (value?: string) => (value ? new Date(value).getTime() : 0);

/** Khoản chưa đóng theo hạn, rồi 2 khoản đóng gần nhất. */
export function feeRows(list: ChildPaymentRequests[], childId: string) {
  const unpaid = unpaidFees(list, childId);
  const paid = (list.find((child) => child.studentId === childId)?.requests ?? [])
    .filter((fee) => fee.status === "paid")
    .sort((a, b) => timeOf(b.paidAt) - timeOf(a.paidAt));
  return {
    unpaid,
    paid,
    rows: [...unpaid.slice(0, MAX_UNPAID), ...paid.slice(0, MAX_PAID)],
    hidden: Math.max(0, unpaid.length - MAX_UNPAID),
  };
}

/** "Toán 9A, 1.500.000đ, hạn 05/01/2027" và nhãn hạn; khoản đã đóng không có nhãn hạn. */
export function feeText(
  fee: StudentPaymentRequest,
  now: Date,
): { detail: string; due: DueLabel | null } {
  const isOpen = isUnpaid(fee);
  const when = isOpen
    ? fee.dueDate && `hạn ${feeDate(fee.dueDate)}`
    : fee.paidAt && `đóng ngày ${feeDate(fee.paidAt)}`;
  return {
    detail: [fee.className, money(fee.finalAmount), when].filter(Boolean).join(", "),
    due: isOpen && fee.dueDate ? feeDueLabel(vnClock(fee.dueDate), now) : null,
  };
}
