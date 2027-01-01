/**
 * Admin payments list. GET /payments/admin/all accepts optional from/to/limit
 * (BE 1fdc227); the app sends none, so it gets every payment. It has no status
 * filter, so the status tabs filter on the app side.
 */
export type PaymentTab = "all" | "pending_cash" | "success" | "pending" | "cancelled";

export const PAYMENT_TABS: { key: PaymentTab; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "pending_cash", label: "Chờ xác nhận TM" },
  { key: "success", label: "Đã thanh toán" },
  { key: "pending", label: "Đang xử lý" },
  { key: "cancelled", label: "Đã huỷ" },
];

/** Tab a BE status belongs to; "init" (old data) counts as in progress. */
export function paymentTabOf(status: string | undefined): PaymentTab | null {
  switch (status) {
    case "pending_cash":
      return "pending_cash";
    case "success":
    case "completed":
      return "success";
    case "pending":
    case "init":
      return "pending";
    case "cancelled":
      return "cancelled";
    default:
      return null; // e.g. failed: only under "Tất cả"
  }
}

export function filterPaymentsByTab<T extends { status?: string }>(list: T[], tab: string): T[] {
  if (tab === "all") return list;
  return list.filter((p) => paymentTabOf(p.status) === tab);
}

/** Letters without accents, for searching: "Đỗ" and "do" are the same. */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();

interface SearchedPayment {
  receiptNo?: string | null;
  subjectName?: string;
  studentId?: { name?: string; studentCode?: string } | null;
  paidBy?: { name?: string } | null;
}

/**
 * Search by student, payer, subject or receipt number. Done here because the
 * whole list is loaded at once; nothing is sent to the server.
 */
export function searchPayments<T extends SearchedPayment>(list: T[], search: string, subjectText: (name: string) => string = (s) => s): T[] {
  const words = plain(search).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((p) => {
    const text = plain(
      [p.studentId?.name, p.studentId?.studentCode, p.paidBy?.name, p.subjectName && subjectText(p.subjectName), p.receiptNo].filter(Boolean).join(" "),
    );
    return words.every((w) => text.includes(w));
  });
}

/** What stays with the center, as the server counts it: a refund, whole or part, is taken off. */
export const keptAmount = (p: { amount?: number; refundedAmount?: number | null }): number =>
  Math.max(0, (Number(p.amount) || 0) - (Number(p.refundedAmount) || 0));

interface CountedPayment {
  status?: string;
  method?: string;
  amount?: number;
  refundedAmount?: number | null;
  /** True while the center still has to check this payment (paid twice, late money...) */
  needsReconciliation?: boolean;
}

/** Scholarships and test payments bring no money in; a missing method (old data) is real money. */
const isRealMoney = (p: CountedPayment) => p.method !== "SCHOLARSHIP" && p.method !== "FAKE";

export interface PaymentSummary {
  /** Counted as in BE finance/revenue.service.ts */
  totalRevenue: number;
  /** Received but not in the revenue yet: waiting to be checked */
  toCheckAmount: number;
  toCheckCount: number;
  totalPending: number;
  totalCompleted: number;
  totalCount: number;
}

/** Summary cards always describe the whole list, whatever tab is open. */
export function summarizePayments(list: CountedPayment[]): PaymentSummary {
  let totalRevenue = 0;
  let toCheckAmount = 0;
  let toCheckCount = 0;
  let totalPending = 0;
  let totalCompleted = 0;
  for (const p of list) {
    const tab = paymentTabOf(p.status);
    if (tab === "success") {
      totalCompleted++;
      if (!isRealMoney(p)) continue;
      if (p.needsReconciliation === true) {
        toCheckCount++;
        toCheckAmount += keptAmount(p);
      } else {
        totalRevenue += keptAmount(p);
      }
    } else if (tab === "pending" || tab === "pending_cash") {
      totalPending++;
    }
  }
  return { totalRevenue, toCheckAmount, toCheckCount, totalPending, totalCompleted, totalCount: list.length };
}

const METHODS: Record<string, string> = {
  CASH: "Tiền mặt",
  PAYOS: "PayOS",
  SCHOLARSHIP: "Học bổng",
  FAKE: "Thử nghiệm",
};

/** Name of a payment method (server codes); null when there is none. */
export const methodLabel = (method: string | undefined): string | null =>
  method ? (METHODS[method] ?? method) : null;
