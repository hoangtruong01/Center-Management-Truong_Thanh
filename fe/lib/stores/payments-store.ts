import { create } from "zustand";
import api from "../api";
import { PaymentApiError } from "@/lib/payment-config";
import { toLocalDateString } from "@/lib/date";
import type { ReceiptInfo } from "@/lib/payments/receipt";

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
      code?: string;
      currentAmount?: number;
    };
  };
}

export interface Payment extends ReceiptInfo {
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

/** Giao dịch trong các danh sách của quản trị: kèm học sinh và cơ sở lúc tạo giao dịch. */
export interface AdminPayment extends ReceiptInfo {
  _id: string;
  studentId?: { _id: string; name?: string; email?: string; studentCode?: string };
  paidBy?: string | { _id?: string; name?: string } | null;
  amount: number;
  method: string;
  status: string;
  failReason?: string;
  createdAt: string;
  branchId?: string | null;
  branchName?: string | null;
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
  pendingCashPayments: AdminPayment[];
  financeOverview: FinanceOverview | null;
  isLoading: boolean;
  error: string | null;

  // Create payment
  createPayment: (data: {
    requestIds: string[];
    method: "PAYOS" | "CASH" | "FAKE";
    studentId?: string;
    /** Tổng tiền đang hiện trên màn; BE từ chối nếu số này đã cũ. */
    expectedAmount?: number;
  }) => Promise<{
    paymentId: string;
    paymentUrl?: string;
    checkoutUrl?: string;
    message?: string;
  }>;

  // Admin
  fetchPendingCashPayments: () => Promise<void>;
  fetchFinanceOverview: (from?: string, to?: string) => Promise<void>;
  confirmCashPayment: (paymentId: string) => Promise<void>;
  /** Bỏ khỏi danh sách chờ một yêu cầu vừa xác nhận hoặc huỷ. */
  dropPendingCash: (paymentId: string) => void;
  /** Huỷ yêu cầu tiền mặt đang chờ. Lỗi ném PaymentApiError (409 = đã được xử lý trước đó). */
  cancelCashPayment: (paymentId: string, reason: string) => Promise<void>;

  // Common
  fetchMyPayments: () => Promise<void>;

  clearError: () => void;
}

/** BE cũ từ chối trường `expectedAmount`: gửi lại đúng một lần không kèm trường này. */
async function postPayment({ expectedAmount, ...data }: Parameters<PaymentsState["createPayment"]>[0]) {
  if (expectedAmount === undefined) return api.post("/payments/create", data);
  try {
    return await api.post("/payments/create", { ...data, expectedAmount });
  } catch (error: unknown) {
    const res = (error as ApiErrorShape).response;
    if (res?.status !== 400 || res.data?.code !== "VALIDATION_FAILED") throw error;
    return api.post("/payments/create", data);
  }
}

export const usePaymentsStore = create<PaymentsState>((set) => ({
  payments: [],
  pendingCashPayments: [],
  financeOverview: null,
  isLoading: false,
  error: null,

  createPayment: async (data) => {
    set({ isLoading: true, error: null });
    try {
      const response = await postPayment(data);
      set({ isLoading: false });
      return response.data;
    } catch (error: unknown) {
      const res = (error as ApiErrorShape).response;
      // ValidationPipe có thể trả mảng câu lỗi.
      const raw = res?.data?.message as string | string[] | undefined;
      const message =
        (Array.isArray(raw) ? raw.join(", ") : raw) || "Lỗi tạo thanh toán";
      set({ isLoading: false, error: message });
      throw new PaymentApiError(message, res?.status, res?.data?.code, res?.data?.currentAmount);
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

  dropPendingCash: (paymentId) =>
    set((state) => ({
      pendingCashPayments: state.pendingCashPayments.filter((p) => p._id !== paymentId),
    })),

  cancelCashPayment: async (paymentId: string, reason: string) => {
    try {
      await api.post(`/payments/cash/${paymentId}/cancel`, { reason });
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
