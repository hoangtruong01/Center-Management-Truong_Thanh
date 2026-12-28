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

export interface PaymentSummary {
  totalRevenue: number;
  totalPending: number;
  totalCompleted: number;
  totalCount: number;
}

/** Summary cards always describe the whole list, whatever tab is open. */
export function summarizePayments(list: { status?: string; amount?: number }[]): PaymentSummary {
  let totalRevenue = 0;
  let totalPending = 0;
  let totalCompleted = 0;
  for (const p of list) {
    const tab = paymentTabOf(p.status);
    if (tab === "success") {
      totalCompleted++;
      totalRevenue += Number(p.amount) || 0;
    } else if (tab === "pending" || tab === "pending_cash") {
      totalPending++;
    }
  }
  return { totalRevenue, totalPending, totalCompleted, totalCount: list.length };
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
