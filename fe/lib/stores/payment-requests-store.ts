import { create } from "zustand";
import api from "../api";
import { PaymentApiError } from "../payment-config";

interface ApiErrorShape {
  response?: {
    status?: number;
    data?: {
      message?: string | string[];
      code?: string;
    };
  };
}

/** Lỗi API có status + mã lỗi BE (vd. 409 PAYMENT_REQUEST_DUPLICATE_PERIOD). */
export class PaymentRequestApiError extends PaymentApiError {
  constructor(
    message: string,
    status?: number,
    public readonly code?: string,
  ) {
    super(message, status);
    this.name = "PaymentRequestApiError";
  }
}

/** Thông điệp lỗi BE (ValidationPipe có thể trả mảng). */
function apiMessage(error: unknown): string | undefined {
  const raw = (error as ApiErrorShape).response?.data?.message;
  return Array.isArray(raw) ? raw[0] : raw;
}

function toApiError(error: unknown, fallback: string): PaymentRequestApiError {
  const res = (error as ApiErrorShape).response;
  const raw = res?.data?.message;
  const message = (Array.isArray(raw) ? raw[0] : raw) || fallback;
  return new PaymentRequestApiError(message, res?.status, res?.data?.code);
}

// Types
export interface StudentPaymentRequest {
  _id: string;
  classPaymentRequestId: string;
  classId: string;
  studentId: string;
  studentName: string;
  studentCode?: string;
  className: string;
  classSubject?: string;
  title: string;
  description?: string;
  dueDate?: string;
  baseAmount: number;
  scholarshipPercent: number;
  scholarshipType?: string;
  discountAmount: number;
  finalAmount: number;
  currency: string;
  status: "pending" | "paid" | "overdue" | "cancelled";
  paidAt?: string;
  createdAt: string;
}

export interface ClassPaymentRequest {
  _id: string;
  classId: string;
  title: string;
  description?: string;
  amount: number;
  currency: string;
  dueDate?: string;
  className: string;
  classSubject?: string;
  totalStudents: number;
  paidCount: number;
  totalCollected: number;
  status: "active" | "cancelled" | "pending_exception";
  /** FIN-03: kỳ thu, vd. "2027-01" */
  periodKey?: string;
  /** FIN-01: thông tin huỷ */
  cancelReason?: string;
  cancelledAt?: string;
  cancelledBy?: { _id?: string; name?: string } | string | null;
  financialSnapshot?: {
    listedRevenue: number;
    scholarshipDiscountTotal: number;
    scholarshipDiscountRatio: number;
    expectedCollectionRate: number;
    estimatedRevenue: number;
    estimatedCost: number;
    minProfitTarget: number;
    projectedProfit: number;
    discountCapAmount: number;
    discountCapPercent: number;
    collectedRevenue: number;
    outstandingAmount: number;
    overdueDebtAmount: number;
    actualCollectionRate: number;
    actualProfit: number;
    riskLevel: "green" | "yellow" | "red";
    isCapExceeded: boolean;
    capExceedPolicy: "block" | "request_exception";
    capExceedReason?: string;
  };
  createdAt: string;
}

export interface ChildPaymentRequests {
  studentId: string;
  studentName: string;
  requests: StudentPaymentRequest[];
}

interface PaymentRequestsState {
  // Student
  myRequests: StudentPaymentRequest[];
  // Parent
  childrenRequests: ChildPaymentRequests[];
  // Admin
  classRequests: ClassPaymentRequest[];

  isLoading: boolean;
  error: string | null;

  // Student actions
  fetchMyRequests: () => Promise<void>;
  fetchAllMyRequests: () => Promise<void>;

  // Parent actions
  fetchChildrenRequests: () => Promise<void>;

  // Admin actions
  fetchClassRequests: (classId?: string, includeCancelled?: boolean) => Promise<void>;
  createClassPaymentRequest: (data: {
    classId: string;
    title: string;
    description?: string;
    amount?: number;
    dueDate?: string;
    /** FIN-03: bỏ trống thì BE lấy YYYY-MM theo hạn nộp */
    periodKey?: string;
    expectedCollectionRate?: number;
    estimatedCost?: number;
    minProfitTarget?: number;
    scholarshipCapPercent?: number;
    capExceedPolicy?: "block" | "request_exception";
    capExceedReason?: string;
  }, idempotencyKey?: string) => Promise<{ classRequest: ClassPaymentRequest; studentCount: number }>;
  getClassRequestStudents: (classRequestId: string) => Promise<{
    total: number;
    paid: number;
    pending: number;
    students: StudentPaymentRequest[];
  }>;
  /** FIN-01: lý do bắt buộc (5–500 ký tự). Ném PaymentRequestApiError (409 = đã huỷ). */
  cancelClassRequest: (id: string, reason: string) => Promise<void>;
  approveClassRequestException: (id: string) => Promise<void>;
  rejectClassRequestException: (id: string, reason?: string) => Promise<void>;

  clearError: () => void;
}

export const usePaymentRequestsStore = create<PaymentRequestsState>((set) => ({
  myRequests: [],
  childrenRequests: [],
  classRequests: [],
  isLoading: false,
  error: null,

  fetchMyRequests: async () => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get("/payment-requests/my/all");
      set({ myRequests: response.data, isLoading: false });
    } catch (error: unknown) {
      const message =
        apiMessage(error) || "Lỗi tải yêu cầu";
      set({ isLoading: false, error: message });
    }
  },

  fetchAllMyRequests: async () => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get("/payment-requests/my/all");
      set({ myRequests: response.data, isLoading: false });
    } catch (error: unknown) {
      const message =
        apiMessage(error) || "Lỗi tải yêu cầu";
      set({ isLoading: false, error: message });
    }
  },

  fetchChildrenRequests: async () => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get("/payment-requests/my-children");
      set({ childrenRequests: response.data, isLoading: false });
    } catch (error: unknown) {
      const message =
        apiMessage(error) || "Lỗi tải yêu cầu";
      set({ isLoading: false, error: message });
    }
  },

  fetchClassRequests: async (classId?: string, includeCancelled?: boolean) => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get("/payment-requests/class", {
        params: {
          ...(classId ? { classId } : {}),
          ...(includeCancelled ? { includeCancelled: "true" } : {}),
        },
      });
      set({ classRequests: response.data, isLoading: false });
    } catch (error: unknown) {
      const message =
        apiMessage(error) || "Lỗi tải yêu cầu";
      set({ isLoading: false, error: message });
    }
  },

  createClassPaymentRequest: async (data, idempotencyKey) => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.post("/payment-requests/class", data, {
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      });
      set({ isLoading: false });
      return response.data;
    } catch (error: unknown) {
      const apiError = toApiError(error, "Lỗi tạo yêu cầu");
      set({ isLoading: false, error: apiError.message });
      throw apiError;
    }
  },

  getClassRequestStudents: async (classRequestId: string) => {
    try {
      const response = await api.get(
        `/payment-requests/class/${classRequestId}/students`,
      );
      return response.data;
    } catch (error: unknown) {
      throw new Error(
        apiMessage(error) || "Lỗi tải danh sách",
      );
    }
  },

  cancelClassRequest: async (id: string, reason: string) => {
    set({ isLoading: true, error: null });
    try {
      await api.delete(`/payment-requests/class/${id}`, { data: { reason } });
      set({ isLoading: false });
    } catch (error: unknown) {
      const apiError = toApiError(error, "Lỗi huỷ yêu cầu");
      set({ isLoading: false, error: apiError.message });
      throw apiError;
    }
  },

  approveClassRequestException: async (id: string) => {
    set({ isLoading: true, error: null });
    try {
      await api.patch(`/payment-requests/class/${id}/exception/approve`);
      set({ isLoading: false });
    } catch (error: unknown) {
      const message =
        apiMessage(error) ||
        "Lỗi duyệt ngoại lệ học bổng";
      set({ isLoading: false, error: message });
      throw new Error(message);
    }
  },

  rejectClassRequestException: async (id: string, reason?: string) => {
    set({ isLoading: true, error: null });
    try {
      await api.patch(`/payment-requests/class/${id}/exception/reject`, {
        reason,
      });
      set({ isLoading: false });
    } catch (error: unknown) {
      const message =
        apiMessage(error) ||
        "Lỗi từ chối ngoại lệ học bổng";
      set({ isLoading: false, error: message });
      throw new Error(message);
    }
  },

  clearError: () => set({ error: null }),
}));
