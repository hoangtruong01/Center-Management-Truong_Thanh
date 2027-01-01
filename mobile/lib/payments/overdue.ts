/**
 * "Quá hạn", same rule as the server (BE overdue-debt.ts): the fee is unpaid
 * and the whole due day has passed in Vietnam time. Due today is not overdue.
 * Worked out when shown: the stored status stays "pending". Only the label
 * changes, an overdue fee is paid the same way.
 */
import { toDate } from "@/lib/format/date";

const DAY_MS = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** 00:00 today in Vietnam. */
export function overdueCutoff(now = new Date()): Date {
  return new Date(Math.floor((now.getTime() + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS);
}

type Fee = { isOverdue?: boolean; status?: string; dueDate?: string | Date | null };

const isUnpaid = (fee: Fee) => fee.status === "pending" || fee.status === "overdue";

export function isOverdueFee(fee: Fee, now = new Date()): boolean {
  if (!isUnpaid(fee)) return false;
  if (fee.isOverdue !== undefined) return fee.isOverdue;
  const due = toDate(fee.dueDate);
  return !!due && due < overdueCutoff(now);
}

/** Status to show on the fee card. */
export function shownFeeStatus(fee: Fee, now = new Date()): string {
  if (!isUnpaid(fee)) return fee.status ?? "";
  return isOverdueFee(fee, now) ? "overdue" : "pending";
}
