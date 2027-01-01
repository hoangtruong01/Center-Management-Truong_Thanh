import { vnd } from "@/lib/payments/charge";
import { isUnpaid } from "@/lib/payments/fees";
import type { StudentPaymentRequest } from "@/lib/stores/payment-requests-store";

export interface AmountChange {
  fee: StudentPaymentRequest;
  from: number;
}

/** Các khoản vừa bấm trả mà danh sách mới cho thấy số tiền đã khác số trên màn lúc bấm. */
export function changedAmounts(asked: StudentPaymentRequest[], fresh: StudentPaymentRequest[]): AmountChange[] {
  return asked.flatMap((old) => {
    const fee = fresh.find((f) => f._id === old._id);
    return fee && isUnpaid(fee) && fee.finalAmount !== old.finalAmount ? [{ fee, from: old.finalAmount }] : [];
  });
}

export const changesText = (changes: AmountChange[]) =>
  changes
    .map(({ fee, from }) => `"${fee.className} · ${fee.title}" từ ${vnd(from)} thành ${vnd(fee.finalAmount)}.`)
    .join(" ");

/** Câu báo khi số tiền đổi lúc đang mở trang. Không tải lại được thì chỉ biết tổng mới. */
export function amountChangedText(changes: AmountChange[], currentAmount?: number): string {
  const head = "Chưa tạo thanh toán nào vì số tiền phải đóng vừa thay đổi.";
  if (changes.length > 0) return `${head} ${changesText(changes)} Xem lại rồi bấm thanh toán.`;
  const total = currentAmount === undefined ? "" : ` Các khoản vừa chọn hiện là ${vnd(currentAmount)}.`;
  return `${head}${total} Xem lại trước khi thanh toán.`;
}
