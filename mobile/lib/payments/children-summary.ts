/**
 * Parent payments: GET /payment-requests/my-children returns one entry per
 * child ({ studentId, studentName, requests }), every child of the parent
 * (childrenIds + childEmail), including children with no fee yet. Each
 * payment is for one child, so totals are shown per child and the family
 * total says how many children it covers.
 */
import { isOverdueFee } from "./overdue";

export interface FeeLike {
  dueDate?: string;
  isOverdue?: boolean;
  status?: string;
  finalAmount?: number;
}

export interface PendingSummary {
  count: number;
  amount: number;
  overdue: number;
}

export interface FamilySummary extends PendingSummary {
  /** children in the list */
  childCount: number;
  /** children with at least one unpaid fee */
  childrenWithPending: number;
}

export const isOpenFee = (r: FeeLike): boolean =>
  r.status === "pending" || r.status === "overdue";

export function pendingSummary(requests: FeeLike[] | undefined): PendingSummary {
  let count = 0;
  let amount = 0;
  let overdue = 0;
  for (const r of requests ?? []) {
    if (!isOpenFee(r)) continue;
    count++;
    amount += Number(r.finalAmount) || 0;
    if (isOverdueFee(r)) overdue++;
  }
  return { count, amount, overdue };
}

export function familySummary(children: { requests?: FeeLike[] }[] | undefined): FamilySummary {
  const total: FamilySummary = { count: 0, amount: 0, overdue: 0, childCount: 0, childrenWithPending: 0 };
  for (const c of children ?? []) {
    const s = pendingSummary(c.requests);
    total.childCount++;
    total.count += s.count;
    total.amount += s.amount;
    total.overdue += s.overdue;
    if (s.count > 0) total.childrenWithPending++;
  }
  return total;
}

/** " · của 2 con" when the unpaid fees belong to more than one child. */
export function childrenSuffix(s: Pick<FamilySummary, "childrenWithPending">): string {
  return s.childrenWithPending > 1 ? ` · của ${s.childrenWithPending} con` : "";
}
