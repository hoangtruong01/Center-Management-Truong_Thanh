import { create } from "zustand";
import api from "../api";
import { friendlyError } from "@/lib/errors";
import { mergeSubjects } from "@/lib/constants/subjects";
import { expenseBody } from "@/lib/finance/expense";
import { ADMIN_PAYROLL_ENABLED } from "@/lib/finance/flags";

export interface FinanceDashboard {
  branchId: string;
  year: number;
  summary: {
    totalRevenue: number;
    totalExpense: number;
    profit: number;
  };
  chart: {
    revenueByMonth: Array<{ month: number; amount: number }>;
    expenseByMonth: Array<{ month: number; amount: number }>;
  };
  revenueBySubject: Array<{ subject: string; amount: number }>;
  detailByMonth: Array<{
    month: number;
    revenue: number;
    expense: number;
    profit: number;
  }>;
}

export interface Expense {
  _id: string;
  branchId: string;
  amount: number;
  description: string;
  expenseDate: string;
  createdAt: string;
  createdBy?: { _id: string; name: string };
}

export interface CreateExpenseDto {
  branchId: string;
  amount: number;
  description: string;
  expenseDate?: string;
}

export interface ClassFinancialHealthItem {
  classRequestId: string;
  classId: string;
  className: string;
  classSubject?: string;
  status: string;
  dueDate?: string;
  totalStudents: number;
  paidCount: number;
  /** Nothing to pay; older servers do not send it. */
  waivedCount?: number;
  paidRate: number;
  snapshot: {
    listedRevenue: number;
    scholarshipDiscountTotal: number;
    scholarshipDiscountRatio: number;
    estimatedRevenue: number;
    estimatedCost: number;
    projectedProfit: number;
    collectedRevenue: number;
    outstandingAmount: number;
    overdueDebtAmount: number;
    actualCollectionRate: number;
    actualProfit: number;
    minProfitTarget: number;
    riskLevel: "green" | "yellow" | "red";
    isCapExceeded: boolean;
  };
}

export interface TeacherPayout {
  _id: string;
  teacherId: string;
  classId: {
    _id: string;
    name: string;
  };
  blockNumber: number;
  amount: number;
  status: "notified" | "confirmed";
  /** set when admin notifies the payout */
  paymentDate?: string;
  /** set when the teacher confirms */
  confirmationDate?: string;
  note?: string;
  createdAt?: string;
}

export interface PayrollBlock {
  blockNumber: number;
  sessionRange: string;
  totalRevenue: number;
  teacherShare: number;
  centerShare: number;
  paymentStatus: "fully_paid" | "partially_paid" | "unpaid";
  studentCount: number;
  paidStudentCount: number;
}

export interface ClassPayrollSummary {
  classId: string;
  className: string;
  teacherName: string;
  totalRevenue: number;
  totalTeacherShare: number;
  blocks: PayrollBlock[];
}

export interface WeeklyClassFinancialReport {
  generatedAt: string;
  branchId: string;
  summary: {
    totalClasses: number;
    red: number;
    yellow: number;
    green: number;
    totalOutstanding: number;
    totalOverdueDebt: number;
  };
  topRisks: Array<{
    classRequestId: string;
    className: string;
    riskLevel: "green" | "yellow" | "red";
    outstandingAmount: number;
    overdueDebtAmount: number;
    actualProfit: number;
    minProfitTarget: number;
    isCapExceeded: boolean;
  }>;
}

interface FinanceState {
  dashboard: FinanceDashboard | null;
  expenses: Expense[];
  classHealth: ClassFinancialHealthItem[];
  weeklyClassReport: WeeklyClassFinancialReport | null;
  payrollSummaries: ClassPayrollSummary[];
  myPayouts: TeacherPayout[];
  isLoading: boolean;
  error: string | null;
  fetchDashboard: (branchId: string, year: number) => Promise<void>;
  fetchClassHealth: (branchId: string, risk?: "all" | "green" | "yellow" | "red") => Promise<void>;
  fetchWeeklyClassReport: (branchId: string) => Promise<void>;
  fetchExpenses: (branchId: string) => Promise<void>;
  fetchPayroll: (branchId: string, month?: number, year?: number) => Promise<void>;
  fetchMyPayouts: () => Promise<void>;
  confirmPayout: (payoutId: string) => Promise<void>;
  createExpense: (data: CreateExpenseDto) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;
  clearError: () => void;
}

/** Only the latest dashboard request counts: the branch can change before the first answer. */
let dashboardSeq = 0;

export const useFinanceStore = create<FinanceState>((set, get) => ({
  dashboard: null,
  expenses: [],
  classHealth: [],
  weeklyClassReport: null,
  payrollSummaries: [],
  myPayouts: [],
  isLoading: false,
  error: null,

  fetchDashboard: async (branchId, year) => {
    const seq = ++dashboardSeq;
    set({ isLoading: true, error: null });
    try {
      const response = await api.get(
        `/admin/finance/dashboard?branchId=${branchId}&year=${year}`
      );
      const { data } = response;
      if (seq !== dashboardSeq) return;
      set({
        dashboard: { ...data, revenueBySubject: mergeSubjects(data.revenueBySubject ?? []) },
        isLoading: false,
      });
    } catch (error: any) {
      if (seq !== dashboardSeq) return;
      set({
        isLoading: false,
        error: friendlyError(error, "Lỗi tải dashboard tài chính"),
      });
    }
  },

  fetchClassHealth: async (branchId, risk = "all") => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get(
        `/admin/finance/class-health?branchId=${branchId}&risk=${risk}`
      );
      set({ classHealth: response.data || [], isLoading: false });
    } catch (error: any) {
      set({
        isLoading: false,
        error: friendlyError(error, "Lỗi tải sức khỏe tài chính lớp"),
      });
    }
  },

  fetchWeeklyClassReport: async (branchId) => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get(
        `/admin/finance/weekly-class-report?branchId=${branchId}`
      );
      set({ weeklyClassReport: response.data || null, isLoading: false });
    } catch (error: any) {
      set({
        isLoading: false,
        error: friendlyError(error, "Lỗi tải báo cáo lớp hàng tuần"),
      });
    }
  },

  fetchExpenses: async (branchId) => {
    if (branchId === "ALL") {
      set({ expenses: [] });
      return;
    }
    set({ isLoading: true, error: null });
    try {
      const response = await api.get(
        `/admin/finance/expenses?branchId=${branchId}`
      );
      set({ expenses: response.data.expenses || [], isLoading: false });
    } catch (error: any) {
      set({
        isLoading: false,
        error: friendlyError(error, "Lỗi tải danh sách chi phí"),
      });
    }
  },

  fetchPayroll: async (branchId, month, year) => {
    // GET /admin/finance/payroll does not exist on the server yet (404).
    // The screen is already hidden by the flag; never call it while off.
    if (!ADMIN_PAYROLL_ENABLED) {
      set({ payrollSummaries: [] });
      return;
    }
    set({ isLoading: true, error: null });
    try {
      const params: any = { branchId };
      if (month) params.month = month;
      if (year) params.year = year;
      const response = await api.get("/admin/finance/payroll", { params });
      set({ payrollSummaries: response.data || [], isLoading: false });
    } catch (error: any) {
      set({
        isLoading: false,
        error: friendlyError(error, "Lỗi tải dữ liệu tính lương"),
      });
    }
  },

  createExpense: async (data) => {
    set({ isLoading: true, error: null });
    try {
      // expenseDate only when it is a valid day (empty → left out, server uses today)
      await api.post("/admin/finance/expenses", expenseBody(data));
      set({ isLoading: false });
    } catch (error: any) {
      set({
        isLoading: false,
        error: friendlyError(error, "Lỗi tạo chi phí"),
      });
      throw error;
    }
  },

  fetchMyPayouts: async () => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.get("/admin/finance/payroll/my-payouts");
      set({ myPayouts: response.data || [], isLoading: false });
    } catch (error: any) {
      set({
        isLoading: false,
        error: friendlyError(error, "Lỗi tải lịch sử nhận lương"),
      });
    }
  },

  confirmPayout: async (payoutId) => {
    set({ isLoading: true, error: null });
    try {
      await api.post(`/admin/finance/payroll/confirm/${payoutId}`);
    } catch (error: any) {
      set({
        isLoading: false,
        error: friendlyError(error, "Lỗi khi xác nhận nhận tiền"),
      });
      throw error;
    }
    // Confirmed: a failed reload must not be reported as a failed confirmation
    await get().fetchMyPayouts();
  },

  deleteExpense: async (id) => {
    set({ isLoading: true, error: null });
    try {
      await api.delete(`/admin/finance/expenses/${id}`);
      set({ isLoading: false });
    } catch (error: any) {
      set({
        isLoading: false,
        error: friendlyError(error, "Lỗi xóa chi phí"),
      });
      throw error;
    }
  },

  clearError: () => set({ error: null }),
}));
