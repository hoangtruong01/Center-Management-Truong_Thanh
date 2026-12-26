import { create } from "zustand";
import api from "../api";
import { PaymentApiError } from "@/lib/payment-config";
import { toLocalDateString } from "@/lib/date";

/** Khoảng ngày (YYYY-MM-DD, giờ VN) của danh sách giao dịch admin. */
export interface PaymentsRange {
  from: string;
  to: string;
}

/** Mặc định 90 ngày gần nhất (tính cả hôm nay). */
export const ADMIN_PAYMENTS_DEFAULT_DAYS = 90;
export function defaultPaymentsRange(now: Date = new Date()): PaymentsRange {
  const from = new Date(now);
  from.setDate(from.getDate() - (ADMIN_PAYMENTS_DEFAULT_DAYS - 1));
  return { from: toLocalDateString(from), to: toLocalDateString(now) };
}

interface ApiErrorShape {
  response?: {
    status?: number;
    data?: {
      message?: string;
    };
  };
}

export interface Payment {
  _id: string;
  requestIds: string[];
  paidBy: string | { _id: string; name?: string; email?: string };
  studentId: string | { _id: string; name?: string; email?: string };
  amount: number;
  method: "PAYOS" | "CASH" | "SCHOLARSHIP" | "FAKE";
  status:
    "init" | "pending" | "success" | "failed" | "cancelled" | "pending_cash";
  vnpTxnRef?: string;
  paidAt?: string;
  createdAt: string;
  branchName?: string;
  subjectName?: string;
}

export interface FinanceOverview {
  summary: {
    totalRevenue: number;
    totalPaymentsCount: number;
    /** @deprecated FIN-02: BE sẽ gỡ, dùng payosRevenue / byMethod.PAYOS. */
    vnpayRevenue?: number;
    payosRevenue?: number;
    cashRevenue: number;
    /** @deprecated FIN-02: học bổng không phải doanh thu, dùng scholarshipAmount. */
    scholarshipRevenue?: number;
    scholarshipAmount?: number;
    previousPeriodRevenue?: number;
    growthRate?: number;
  };
  monthlyData: Array<{
    month: string;
    revenue: number;
    count: number;
  }>;
  byMethod: {
    PAYOS: number;
    CASH: number;
    SCHOLARSHIP: number;
    FAKE?: number;
  };
}

interface PaymentsState {
  payments: Payment[];
  allPayments: Payment[];
  /** Khoảng ngày đang xem ở tab lịch sử giao dịch (gửi from/to lên BE). */
  allPaymentsRange: PaymentsRange;
  pendingCashPayments: Payment[];
  financeOverview: FinanceOverview | null;
  isLoading: boolean;
  error: string | null;

  // Create payment
  createPayment: (data: {
    requestIds: string[];
    method: "PAYOS" | "CASH" | "FAKE";
    studentId?: string;
  }) => Promise<{
    paymentId: string;
    paymentUrl?: string;
    checkoutUrl?: string;
    message?: string;
  }>;

  // Admin
  fetchPendingCashPayments: () => Promise<void>;
  /** Tải giao dịch theo khoảng ngày; không truyền thì dùng khoảng đang xem (mặc định 90 ngày). */
  fetchAllPayments: (range?: PaymentsRange) => Promise<void>;
  fetchFinanceOverview: (from?: string, to?: string) => Promise<void>;
  confirmCashPayment: (paymentId: string) => Promise<void>;
  /** Huỷ yêu cầu tiền mặt đang chờ. Lỗi ném PaymentApiError (409 = đã được xử lý trước đó). */
  cancelCashPayment: (paymentId: string, reason: string) => Promise<void>;

  // Common
  fetchMyPayments: () => Promise<void>;

  clearError: () => void;
}

export const usePaymentsStore = create<PaymentsState>((set, get) => ({
  payments: [],
  allPayments: [],
  allPaymentsRange: defaultPaymentsRange(),
  pendingCashPayments: [],
  financeOverview: null,
  isLoading: false,
  error: null,

  createPayment: async (data) => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.post("/payments/create", data);
      set({ isLoading: false });
      return response.data;
    } catch (error: unknown) {
      const res = (error as ApiErrorShape).response;
      // ValidationPipe có thể trả mảng câu lỗi.
      const raw = res?.data?.message as string | string[] | undefined;
      const message =
        (Array.isArray(raw) ? raw.join(", ") : raw) || "Lỗi tạo thanh toán";
      set({ isLoading: false, error: message });
      throw new PaymentApiError(message, res?.status);
    }
  },

  fetchAllPayments: async (range?: PaymentsRange) => {
    const params = range ?? get().allPaymentsRange;
    set({ isLoading: true, error: null, allPaymentsRange: params });
    try {
      const response = await api.get("/payments/admin/all", {
        params: { from: params.from, to: params.to },
      });
      set({ allPayments: response.data, isLoading: false });
    } catch (error: unknown) {
      const message =
        (error as ApiErrorShape).response?.data?.message ||
        "Lỗi tải tất cả thanh toán";
      set({ isLoading: false, error: message });
    }
  },

  fetchFinanceOverview: async (from?: string, to?: string) => {
    set({ isLoading: true, error: null });
    try {
      const params = new URLSearchParams();
      if (from) params.append("from", from);
      if (to) params.append("to", to);

      const url = `/payments/admin/finance-overview${params.toString() ? `?${params.toString()}` : ""}`;

      const response = await api.get(url);

      set({ financeOverview: response.data, isLoading: false });
    } catch (error: unknown) {
      const message =
        (error as ApiErrorShape).response?.data?.message ||
        "Lỗi tải dữ liệu tài chính";
      set({ isLoading: false, error: message });
    }
  },

  fetchPendingCashPayments: async () => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get("/payments/cash/pending");
      set({ pendingCashPayments: response.data, isLoading: false });
    } catch (error: unknown) {
      const message =
        (error as ApiErrorShape).response?.data?.message || "Lỗi tải danh sách";
      set({ isLoading: false, error: message });
    }
  },

  confirmCashPayment: async (paymentId: string) => {
    set({ isLoading: true, error: null });
    try {
      await api.post("/payments/cash/confirm", { paymentId });
      set({ isLoading: false });
    } catch (error: unknown) {
      const message =
        (error as ApiErrorShape).response?.data?.message || "Lỗi xác nhận";
      set({ isLoading: false, error: message });
      throw new Error(message);
    }
  },

  cancelCashPayment: async (paymentId: string, reason: string) => {
    try {
      await api.post(`/payments/cash/${paymentId}/cancel`, { reason });
      set((state) => ({
        pendingCashPayments: state.pendingCashPayments.filter(
          (p) => p._id !== paymentId,
        ),
      }));
    } catch (error: unknown) {
      const res = (error as ApiErrorShape).response;
      const raw = res?.data?.message as string | string[] | undefined;
      const message =
        (Array.isArray(raw) ? raw.join(", ") : raw) ||
        "Không huỷ được yêu cầu tiền mặt";
      throw new PaymentApiError(message, res?.status);
    }
  },

  fetchMyPayments: async () => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get("/payments/my");
      set({ payments: response.data, isLoading: false });
    } catch (error: unknown) {
      const message =
        (error as ApiErrorShape).response?.data?.message ||
        "Lỗi tải thanh toán";
      set({ isLoading: false, error: message });
    }
  },

  clearError: () => set({ error: null }),
}));
