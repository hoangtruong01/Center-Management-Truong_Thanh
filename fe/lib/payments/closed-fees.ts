import type { StudentPaymentRequest } from "@/lib/stores/payment-requests-store";

/** Trong các khoản vừa bấm trả, những khoản danh sách mới cho thấy không còn phải đóng. */
export function closedAmong(ids: string[], fresh: StudentPaymentRequest[]) {
  return fresh.filter(
    (fee) =>
      ids.includes(fee._id) &&
      (fee.status === "waived" || fee.status === "cancelled" || fee.status === "paid"),
  );
}

/** Câu báo khi bấm trả mà khoản đã đóng lại; nói rõ miễn, huỷ hay đã thanh toán. */
export function closedMessage(closed: StudentPaymentRequest[], asked: number): string {
  const parts = closed.map((fee) => {
    if (fee.status === "waived") return `"${fee.title}" đã được miễn, không cần đóng.`;
    if (fee.status === "cancelled") return `"${fee.title}" đã bị huỷ, không cần đóng.`;
    return `"${fee.title}" đã thanh toán rồi, không cần đóng lại.`;
  });
  const rest = asked > closed.length ? " Chọn lại các khoản còn phải đóng để thanh toán." : "";
  return `Chưa tạo thanh toán nào. ${parts.join(" ")}${rest}`;
}
