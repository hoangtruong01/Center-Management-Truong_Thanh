import { create } from "zustand";
import api from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { isOpenFee } from "@/lib/payments/children-summary";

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
  /** Money taken off by the scholarship; the percent is 0 when it is a fixed amount. */
  discountAmount: number;
  finalAmount: number;
  currency: string;
  status: "pending" | "paid" | "overdue" | "cancelled" | "waived";
  /** Worked out by the server; older servers do not send it. */
  isOverdue?: boolean;
  paidAt?: string;
  createdAt: string;
}

export interface ChildPaymentRequests {
  studentId: string;
  studentName: string;
  requests: StudentPaymentRequest[];
}

interface PaymentRequestsState {
  // Student
  /** Still to pay. */
  myRequests: StudentPaymentRequest[];
  /** Every fee, paid ones too; null until GET /payment-requests/my/all has answered. */
  allMyRequests: StudentPaymentRequest[] | null;
  // Parent
  childrenRequests: ChildPaymentRequests[];

  isLoading: boolean;
  error: string | null;

  // Student actions
  fetchMyRequests: () => Promise<void>;
  fetchAllMyRequests: () => Promise<void>;

  // Parent actions
  fetchChildrenRequests: () => Promise<void>;

  clearError: () => void;
}

export const usePaymentRequestsStore = create<PaymentRequestsState>((set) => ({
  myRequests: [],
  allMyRequests: null,
  childrenRequests: [],
  isLoading: false,
  error: null,

  fetchMyRequests: async () => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get("/payment-requests/my");
      set({ myRequests: response.data, isLoading: false });
    } catch (error: any) {
      const message =
        friendlyError(error, "Lỗi tải yêu cầu thanh toán");
      set({ isLoading: false, error: message });
    }
  },

  fetchAllMyRequests: async () => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get<StudentPaymentRequest[]>("/payment-requests/my/all");
      set({ allMyRequests: response.data, myRequests: response.data.filter(isOpenFee), isLoading: false });
    } catch (error: any) {
      const message =
        friendlyError(error, "Lỗi tải yêu cầu thanh toán");
      set({ isLoading: false, error: message });
    }
  },

  fetchChildrenRequests: async () => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get("/payment-requests/my-children");
      set({ childrenRequests: response.data, isLoading: false });
    } catch (error: any) {
      const message =
        friendlyError(error, "Lỗi tải yêu cầu thanh toán");
      set({ isLoading: false, error: message });
    }
  },

  clearError: () => set({ error: null }),
}));
