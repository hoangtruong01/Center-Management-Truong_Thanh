import { create } from "zustand";
import api from "@/lib/api";
import { errorCode, friendlyError } from "@/lib/errors";
import { postWithCompat } from "@/lib/api-compat";
import { createPaymentBody, type PayMethod } from "@/lib/payments/payer";

export type PaymentMethod = PayMethod;

export interface CreatePaymentResult {
  paymentId: string;
  paymentUrl?: string;   // PayOS real link
  checkoutUrl?: string;  // Fake PayOS link
  vnpTxnRef?: string;
  message?: string;
}

/** The fee waits for approval again, or was removed, while the parent was looking at it. */
const FEE_GONE_TEXT = "Khoản này không còn trong danh sách. Danh sách sẽ được tải lại.";

interface PaymentsState {
  isLoading: boolean;
  error: string | null;

  createPayment: (params: {
    requestIds: string[];
    method: PaymentMethod;
    studentId?: string;
    /** Total the family sees while paying. */
    expectedAmount?: number;
  }) => Promise<CreatePaymentResult>;

  confirmFakePayment: (
    paymentId: string,
    status: "SUCCESS" | "CANCELLED"
  ) => Promise<{ success: boolean; message: string }>;

  clearError: () => void;
}

export const usePaymentsStore = create<PaymentsState>((set) => ({
  isLoading: false,
  error: null,

  createPayment: async ({ requestIds, method, studentId, expectedAmount }) => {
    set({ isLoading: true, error: null });
    try {
      // platform=mobile makes PayOS send the user back to the app
      // (giaoduc-truongthanh://payment-result) instead of the web site.
      // TODO(remove after SEC-01 is on production): use api.post directly.
      // studentId is sent only when paying for a child (parent).
      const response = await postWithCompat(
        "/payments/create",
        createPaymentBody({ requestIds, method, studentId, expectedAmount }),
        (url, body) => api.post(url, body),
      );
      set({ isLoading: false });
      return response.data as CreatePaymentResult;
    } catch (error: any) {
      const message =
        friendlyError(error, "Lỗi tạo giao dịch thanh toán");
      set({ isLoading: false, error: message });
      // Keep the server's code: the modal refreshes the list on some of them.
      const gone = error?.response?.status === 404;
      throw Object.assign(new Error(gone ? FEE_GONE_TEXT : message), {
        code: gone ? "PAYMENT_REQUEST_GONE" : errorCode(error),
        currentAmount: error?.response?.data?.currentAmount,
      });
    }
  },

  confirmFakePayment: async (paymentId, status) => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.post("/payments/fake/callback", {
        paymentId,
        status,
      });
      set({ isLoading: false });
      return response.data;
    } catch (error: any) {
      const message =
        friendlyError(error, "Lỗi xác nhận thanh toán");
      set({ isLoading: false, error: message });
      throw new Error(message);
    }
  },

  clearError: () => set({ error: null }),
}));
