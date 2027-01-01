/**
 * Thanh toán giả (FAKE) chỉ dùng khi phát triển. Mặc định TẮT: chỉ hiện khi build web
 * với NEXT_PUBLIC_ENABLE_FAKE_PAYMENT=true. Backend production luôn từ chối FAKE.
 */
export const ENABLE_FAKE_PAYMENT =
  process.env.NEXT_PUBLIC_ENABLE_FAKE_PAYMENT === "true";

/** Lỗi tạo thanh toán, giữ lại mã HTTP để giao diện xử lý đúng từng trường hợp. */
export class PaymentApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly code?: string,
    /** Tổng hiện tại của các khoản vừa gửi, kèm mã CHARGE_AMOUNT_CHANGED. */
    public readonly currentAmount?: number,
  ) {
    super(message);
    this.name = "PaymentApiError";
  }
}

/**
 * Khoản phí không thể thanh toán tiếp từ màn hiện tại và cần tải lại danh sách:
 * - 409: còn yêu cầu tiền mặt chờ xác nhận, hoặc số tiền vừa thay đổi;
 * - 400 CHARGE_NOT_PAYABLE: khoản vừa đóng, bị huỷ hoặc được miễn;
 * - 400 "đã được thanh toán": PayOS báo khoản này đã trả xong.
 */
export function needsRefreshAfterPaymentError(error: unknown): boolean {
  if (!(error instanceof PaymentApiError)) return false;
  if (error.status === 409 || error.code === "CHARGE_NOT_PAYABLE") return true;
  return error.status === 400 && /đã được thanh toán/i.test(error.message);
}
