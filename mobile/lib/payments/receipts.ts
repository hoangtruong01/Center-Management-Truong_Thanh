/** Receipts of received payments (FIN-07). A payment made before receipts existed has no number. */
import api from "@/lib/api";
import { errorCode, friendlyError } from "@/lib/errors";
import { formatDateTimeVN, formatDateVN, toDate } from "@/lib/format/date";
import { moneyText } from "@/lib/format/numbers";

/** What GET /payments/my and /payments/admin/all say about it; missing with an older server. */
export interface ReceiptFields {
  receiptNo?: string | null;
  refundedAmount?: number | null;
  refundedAt?: string | null;
}

export interface OwnPayment extends ReceiptFields {
  _id: string;
  requestIds?: string[];
  amount: number;
  method?: string;
  status: string;
  paidAt?: string;
  createdAt?: string;
}

/** GET /payments/:id/receipt. What the server does not know is null. */
export interface Receipt extends ReceiptFields {
  centerName?: string | null;
  branchName?: string | null;
  address?: string | null;
  hotline?: string | null;
  student?: { name?: string | null; code?: string | null } | null;
  items?: { title?: string | null; className?: string | null; amount?: number | null }[] | null;
  method?: string | null;
  paidAt?: string | null;
  /** Who took the cash. */
  collectedBy?: string | null;
  amount: number;
  amountInWords?: string | null;
}

/** The words a family knows, not the name of the gateway alone. */
export const receiptMethod = (method?: string | null): string =>
  method === "CASH" ? "Tiền mặt" : method === "PAYOS" ? "Chuyển khoản PayOS" : method === "FAKE" ? "Thử nghiệm" : (method ?? "");

/** The number, only for money that was received. */
export const receiptNoOf = (p: ReceiptFields & { status?: string }): string => (p.status === "success" && p.receiptNo?.trim()) || "";

/** "Đã hoàn 1.200.000 ₫ ngày 13/01/2027"; empty when nothing was given back. */
export function refundText({ refundedAmount, refundedAt }: ReceiptFields): string {
  if (!(Number(refundedAmount) > 0)) return "";
  return `Đã hoàn ${moneyText(refundedAmount)}${toDate(refundedAt) ? ` ngày ${formatDateVN(refundedAt)}` : ""}`;
}

const timeOf = (p: OwnPayment) => toDate(p.paidAt ?? p.createdAt)?.getTime() ?? 0;

/** Money received from the family, newest first. */
export const receivedPayments = (list: unknown): OwnPayment[] =>
  (Array.isArray(list) ? (list as OwnPayment[]) : []).filter((p) => p?.status === "success" && Number(p.amount) > 0).sort((a, b) => timeOf(b) - timeOf(a));

export const fetchReceived = async (): Promise<OwnPayment[]> => receivedPayments((await api.get("/payments/my")).data);

interface PaidFee {
  _id: string;
  title?: string;
  className?: string;
  studentName?: string;
}

const unique = (words: (string | undefined)[]) => [...new Set(words.filter(Boolean))].join(", ");

/** What was paid for, from the fees on the same screen. `parent`: also which child. */
export function paymentWords(p: OwnPayment, fees: PaidFee[], parent: boolean): { title: string; detail: string } {
  const paid = fees.filter((f) => p.requestIds?.some((id) => String(id) === f._id));
  const when = toDate(p.paidAt ?? p.createdAt) ? formatDateTimeVN(p.paidAt ?? p.createdAt) : "";
  return {
    title: unique(paid.map((f) => f.className)) || "Học phí",
    detail: [[parent && unique(paid.map((f) => f.studentName)), unique(paid.map((f) => f.title))], [when, receiptMethod(p.method)]]
      .map((line) => line.filter(Boolean).join(" · "))
      .filter(Boolean)
      .join("\n"),
  };
}

/** The lines of the paper; one the server did not fill is left out. */
export function receiptLines(r: Receipt): { label: string; value: string }[] {
  const items = r.items ?? [];
  const student = [r.student?.name, r.student?.code && `(${r.student.code})`].filter(Boolean).join(" ");
  const one = items.length < 2;
  return [
    { label: "Học sinh", value: student },
    { label: "Lớp", value: one ? (items[0]?.className ?? "") : "" },
    { label: "Nội dung", value: one ? (items[0]?.title ?? "") : "" },
    { label: "Hình thức", value: receiptMethod(r.method) },
    { label: "Thời gian", value: toDate(r.paidAt) ? formatDateTimeVN(r.paidAt) : "" },
    { label: "Người thu", value: r.method === "CASH" ? (r.collectedBy ?? "") : "" },
  ].filter((line) => line.value);
}

/** Several fees in one payment: each with its class and amount. */
export const receiptItems = (r: Receipt) =>
  (r.items ?? []).length < 2
    ? []
    : (r.items ?? []).map((i) => ({ label: [i.title, i.className].filter(Boolean).join(" · ") || "Học phí", value: moneyText(i.amount) }));

export type ReceiptAnswer = { receipt: Receipt } | { none: string };

const NONE = "Giao dịch này không có biên lai. Trung tâm chỉ cấp biên lai cho các khoản nhận từ khi có tính năng này. Cần giấy xác nhận thì liên hệ trung tâm.";

/** `none`: why there is no receipt; asking again would not help. Other failures are thrown. */
export async function fetchReceipt(paymentId: string): Promise<ReceiptAnswer> {
  try {
    return { receipt: (await api.get<Receipt>(`/payments/${paymentId}/receipt`)).data };
  } catch (error) {
    if (errorCode(error) === "RECEIPT_NOT_AVAILABLE") return { none: NONE };
    const status = (error as { response?: { status?: number } })?.response?.status;
    if (status === 404 || status === 403) return { none: "Không tìm thấy biên lai này, hoặc tài khoản đang dùng không xem được." };
    throw new Error(friendlyError(error, "Chưa tải được biên lai. Vui lòng thử lại."));
  }
}

/** Where the file is, for the download. */
export const receiptFile = (paymentId: string, receiptNo?: string | null) => ({
  path: `/payments/${paymentId}/receipt.pdf`,
  options: { cacheFolder: "receipts", key: paymentId, nameHint: `${receiptNo || "bien-lai"}.pdf` },
});
