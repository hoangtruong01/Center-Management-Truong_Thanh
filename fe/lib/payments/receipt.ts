/** Biên lai học phí (FIN-07), dùng chung cho quản trị, phụ huynh và học sinh. */
import api from "@/lib/api";
import { filenameFromDisposition } from "@/lib/content-disposition";
import { formatDate } from "@/lib/date";
import { vnd } from "@/lib/payments/charge";
import { saveBlob } from "@/lib/services/reports.service";

/** Có trong mọi danh sách giao dịch. Giao dịch cũ và máy chủ cũ không có số biên lai. */
export interface ReceiptInfo {
  receiptNo?: string | null;
  refundedAmount?: number | null;
  refundedAt?: string | null;
}

/** GET /payments/:id/receipt. Trường không có thì null. */
export interface Receipt {
  receiptNo: string;
  centerName: string;
  branchName: string | null;
  address: string | null;
  hotline: string | null;
  student: { name: string | null; code: string | null };
  /** Một giao dịch có thể trả nhiều khoản; tổng các khoản bằng `amount`. */
  items: { title: string; className: string | null; amount: number }[];
  method: string;
  paidAt: string | null;
  /** Người xác nhận, chỉ có khi trả tiền mặt. */
  collectedBy: string | null;
  amount: number;
  amountInWords: string | null;
  refundedAmount: number | null;
  refundedAt: string | null;
}

export const receiptPath = (paymentId: string) => `/payments/${paymentId}/receipt`;

const METHOD: Partial<Record<string, string>> = { PAYOS: "Chuyển khoản PayOS", CASH: "Tiền mặt" };
export const receiptMethod = (method: string) => METHOD[method] ?? method;

/** "Đã hoàn 1.200.000 đ ngày 13/01/2027"; trống khi chưa hoàn. */
export function refundText({ refundedAmount, refundedAt }: ReceiptInfo): string {
  if (!refundedAmount) return "";
  return `Đã hoàn ${vnd(refundedAmount)}${refundedAt ? ` ngày ${formatDate(refundedAt)}` : ""}`;
}

/** Tải file PDF về máy. Lỗi thì ném Error có câu để hiện. */
export async function downloadReceipt(paymentId: string, receiptNo: string): Promise<void> {
  try {
    const { data, headers } = await api.get<Blob>(`${receiptPath(paymentId)}.pdf`, { responseType: "blob" });
    saveBlob(data, filenameFromDisposition(headers?.["content-disposition"]) ?? `${receiptNo}.pdf`);
  } catch {
    throw new Error("Chưa tải được biên lai. Vui lòng thử lại.");
  }
}
