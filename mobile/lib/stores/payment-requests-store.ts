import { create } from "zustand";
import api from "@/lib/api";
import { friendlyError } from "@/lib/errors";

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
  status: "pending" | "paid" | "overdue" | "cancelled";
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
  myRequests: StudentPaymentRequest[];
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
      const response = await api.get("/payment-requests/my/all");
      set({ myRequests: response.data, isLoading: false });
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
