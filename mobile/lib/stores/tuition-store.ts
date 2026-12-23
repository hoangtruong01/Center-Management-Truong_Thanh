import { create } from "zustand";
import api from "@/lib/api";
import { friendlyError } from "@/lib/errors";

export interface TuitionRecord {
  _id: string;
  id?: string;
  studentId: string;
  classId: string;
  amount: number;
  currency: string;
  period: string; // e.g., "2025-01" for January 2025
  dueDate: string;
  paidDate?: string;
  status: "pending" | "paid" | "overdue" | "partial";
  paidAmount?: number;
  paymentMethod?: "cash" | "bank_transfer" | "momo" | "other";
  notes?: string;
  receiptUrl?: string;
  createdAt: string;
  updatedAt?: string;
  // Populated
  student?: {
    _id: string;
    name: string;
    email: string;
  };
  class?: {
    _id: string;
    name: string;
  };
}

interface FetchTuitionParams {
  studentId?: string;
  classId?: string;
  status?: "pending" | "paid" | "overdue" | "partial";
  period?: string;
}

interface TuitionState {
  records: TuitionRecord[];
  isLoading: boolean;
  error: string | null;

  // Actions
  fetchTuition: (params?: FetchTuitionParams) => Promise<void>;
  fetchMyTuition: () => Promise<void>;
  fetchChildrenTuition: () => Promise<void>;
  clearError: () => void;
}

export const useTuitionStore = create<TuitionState>((set) => ({
  records: [],
  isLoading: false,
  error: null,

  fetchTuition: async (params?: FetchTuitionParams) => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get("/tuition", { params });
      const records = Array.isArray(response.data)
        ? response.data
        : response.data.tuition || [];

      set({
        records: records.map((r: TuitionRecord) => ({ ...r, id: r._id })),
        isLoading: false,
      });
    } catch (error: any) {
      const message =
        friendlyError(error, "Lỗi khi tải danh sách học phí");
      set({ isLoading: false, error: message });
    }
  },

  fetchMyTuition: async () => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get("/tuition/my");
      const records = Array.isArray(response.data)
        ? response.data
        : response.data.tuition || [];

      set({
        records: records.map((r: TuitionRecord) => ({ ...r, id: r._id })),
        isLoading: false,
      });
    } catch (error: any) {
      const message = friendlyError(error, "Lỗi khi tải học phí");
      set({ isLoading: false, error: message });
    }
  },

  fetchChildrenTuition: async () => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get("/tuition/my-children");
      const records = Array.isArray(response.data)
        ? response.data
        : response.data.tuition || [];

      set({
        records: records.map((r: TuitionRecord) => ({ ...r, id: r._id })),
        isLoading: false,
      });
    } catch (error: any) {
      const message =
        friendlyError(error, "Lỗi khi tải học phí con");
      set({ isLoading: false, error: message });
    }
  },

  clearError: () => set({ error: null }),
}));
