"use client";

import { useEffect, useState, useMemo } from "react";
import { useAuthStore } from "@/lib/stores/auth-store";
import { usePaymentRequestsStore } from "@/lib/stores/payment-requests-store";
import { defaultPaymentsRange, usePaymentsStore } from "@/lib/stores/payments-store";
import { useBranchesStore } from "@/lib/stores/branches-store";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import RejectDialog from "@/components/ui/reject-dialog";
import {
  Loader2,
  Plus,
  CheckCircle,
  RefreshCw,
  Eye,
  Trash2,
  Search,
  X,
  FileSpreadsheet,
} from "lucide-react";
import api from "@/lib/api";
import { notify } from "@/lib/notify";
import { toLocalDateString } from "@/lib/date";
import { amountError, futureDateError } from "@/lib/validation";
import ReconciliationTab, {
  paymentMethodLabel,
  useReconciliation,
} from "@/components/admin/payments/reconciliation-tab";
import CancelCashDialog from "@/components/admin/payments/cancel-cash-dialog";
import RevenueByMethod from "@/components/admin/finance/revenue-by-method";
import CancelClassRequestDialog from "@/components/admin/payments/cancel-class-request-dialog";
import {
  PaymentRequestApiError,
  type ClassPaymentRequest,
} from "@/lib/stores/payment-requests-store";
import ExportTuitionDebtDialog from "@/components/reports/export-tuition-debt-dialog";
import { PaymentApiError } from "@/lib/payment-config";
import { logError } from "@/lib/log";

interface ClassInfo {
  _id: string;
  name: string;
  subject?: string;
  grade?: string;
  fee: number;
  studentIds: string[];
  branchId?: string | { _id: string; name: string };
}

interface StudentInfo {
  _id: string;
  name?: string;
  email?: string;
  studentCode?: string;
  branchId?: string;
}

interface PaymentWithStudent {
  _id: string;
  studentId?: StudentInfo;
  paidBy?: string | { _id?: string; name?: string } | null;
  amount: number;
  method: string;
  status: string;
  failReason?: string;
  createdAt: string;
  branchName?: string;
  subjectName?: string;
}

function paymentStatusBadge(status: string): { label: string; className: string } {
  switch (status) {
    case "success":
      return { label: "Thành công", className: "bg-green-100 text-green-800" };
    case "pending":
    case "init":
      return { label: "Đang xử lý", className: "bg-yellow-100 text-yellow-800" };
    case "pending_cash":
      return { label: "Chờ nộp tiền mặt", className: "bg-amber-100 text-amber-800" };
    case "cancelled":
      return { label: "Đã huỷ", className: "bg-gray-100 text-gray-700" };
    case "failed":
      return { label: "Thất bại", className: "bg-red-100 text-red-800" };
    default:
      return { label: status, className: "bg-red-100 text-red-800" };
  }
}

interface StudentPaymentStatus {
  _id: string;
  studentName: string;
  studentCode?: string;
  finalAmount: number;
  scholarshipPercent: number;
  status: string;
}

interface StudentsData {
  total: number;
  paid: number;
  pending: number;
  students: StudentPaymentStatus[];
}

/** Khoá cho Idempotency-Key, mỗi lần mở form một khoá. */
function newFormKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** "YYYY-MM" của hạn nộp, không có hạn thì tháng hiện tại (theo giờ máy, VN). */
function defaultPeriodKey(dueDate: string): string {
  return (dueDate || toLocalDateString()).slice(0, 7);
}

const MIN_AMOUNT = 1_000;
const MAX_AMOUNT = 1_000_000_000;

export default function AdminPaymentRequestsPage() {
  const { user } = useAuthStore();
  const {
    classRequests,
    fetchClassRequests,
    createClassPaymentRequest,
    cancelClassRequest,
    getClassRequestStudents,
    approveClassRequestException,
    rejectClassRequestException,
    isLoading: requestsLoading,
  } = usePaymentRequestsStore();
  const {
    pendingCashPayments,
    allPayments,
    allPaymentsRange,
    fetchPendingCashPayments,
    fetchAllPayments,
    confirmCashPayment,
    cancelCashPayment,
  } = usePaymentsStore();
  const confirm = useConfirm();
  const [cancellingCash, setCancellingCash] =
    useState<PaymentWithStudent | null>(null);
  const { branches, fetchBranches } = useBranchesStore();

  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [showCreateForm, setShowCreateForm] = useState(false);

  // === Form state voi multi-select ===
  const [selectedBranches, setSelectedBranches] = useState<string[]>([]);
  const [selectedGrades, setSelectedGrades] = useState<string[]>([]);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState<number | "">("");
  const [dueDate, setDueDate] = useState("");
  // FIN-03: kỳ thu; chưa sửa tay thì lấy YYYY-MM theo hạn nộp (hoặc tháng này)
  const [periodKey, setPeriodKey] = useState("");
  const [periodTouched, setPeriodTouched] = useState(false);
  // FIN-03: mỗi lần mở form một khoá, gửi kèm Idempotency-Key để bấm lại không tạo trùng
  const [formKey, setFormKey] = useState(() => newFormKey());
  // FIN-01: hộp thoại huỷ khoản thu, hiện cả khoản đã huỷ
  const [resumingCancelId, setResumingCancelId] = useState<string | null>(null);
  const [cancellingRequest, setCancellingRequest] =
    useState<ClassPaymentRequest | null>(null);
  const [rejectingException, setRejectingException] =
    useState<ClassPaymentRequest | null>(null);
  const [showCancelled, setShowCancelled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCreatingMultiple, setIsCreatingMultiple] = useState(false);

  // === Filter state ===
  const [filterBranch, setFilterBranch] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [showExportDebt, setShowExportDebt] = useState(false);

  const [viewingRequest, setViewingRequest] = useState<string | null>(null);
  const [studentsData, setStudentsData] = useState<StudentsData | null>(null);
  const [activeTab, setActiveTab] = useState<
    "requests" | "cash" | "history" | "reconciliation"
  >("requests");
  const reconciliation = useReconciliation(user?.role === "admin");

  useEffect(() => {
    if (user?.role === "admin") fetchClassRequests(undefined, showCancelled);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCancelled]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchClassRequests(undefined, showCancelled);
      fetchPendingCashPayments();
      fetchClasses();
      fetchAllPayments();
      fetchBranches();
    }, 100);

    return () => clearTimeout(timer);
  }, [user]);

  const fetchClasses = async () => {
    try {
      const response = await api.get("/classes");
      setClasses(response.data);
    } catch (error) {
      logError("Error fetching classes:", error);
    }
  };

  // === Computed values cho cascade filters ===
  const getBranchId = (cls: ClassInfo): string => {
    if (!cls.branchId) return "";
    if (typeof cls.branchId === "string") return cls.branchId;
    return cls.branchId._id;
  };

  // Lay danh sach cac khoi tu classes da loc theo co so
  const availableGrades = useMemo(() => {
    let filtered = classes;
    if (selectedBranches.length > 0) {
      filtered = classes.filter((c) =>
        selectedBranches.includes(getBranchId(c)),
      );
    }
    const grades = [...new Set(filtered.map((c) => c.grade).filter(Boolean))];
    return grades.sort();
  }, [classes, selectedBranches]);

  // Lay danh sach cac mon tu classes da loc theo co so + khoi
  const availableSubjects = useMemo(() => {
    let filtered = classes;
    if (selectedBranches.length > 0) {
      filtered = filtered.filter((c) =>
        selectedBranches.includes(getBranchId(c)),
      );
    }
    if (selectedGrades.length > 0) {
      filtered = filtered.filter(
        (c) => c.grade && selectedGrades.includes(c.grade),
      );
    }
    const subjects = [
      ...new Set(filtered.map((c) => c.subject).filter(Boolean)),
    ];
    return subjects.sort();
  }, [classes, selectedBranches, selectedGrades]);

  // Lay danh sach cac lop da loc
  const filteredClasses = useMemo(() => {
    let filtered = classes;
    if (selectedBranches.length > 0) {
      filtered = filtered.filter((c) =>
        selectedBranches.includes(getBranchId(c)),
      );
    }
    if (selectedGrades.length > 0) {
      filtered = filtered.filter(
        (c) => c.grade && selectedGrades.includes(c.grade),
      );
    }
    if (selectedSubjects.length > 0) {
      filtered = filtered.filter(
        (c) => c.subject && selectedSubjects.includes(c.subject),
      );
    }
    return filtered;
  }, [classes, selectedBranches, selectedGrades, selectedSubjects]);

  // Tinh tong so hoc sinh tu cac lop da chon
  const totalStudentsInSelectedClasses = useMemo(() => {
    const classesToUse =
      selectedClasses.length > 0
        ? classes.filter((c) => selectedClasses.includes(c._id))
        : filteredClasses;
    return classesToUse.reduce(
      (sum, c) => sum + (c.studentIds?.length || 0),
      0,
    );
  }, [classes, selectedClasses, filteredClasses]);

  // === Filter data cho cac tab ===
  const filteredClassRequests = useMemo(() => {
    let result = classRequests;
    if (filterBranch) {
      result = result.filter(
        (r) =>
          r.className?.toLowerCase().includes(filterBranch.toLowerCase()) ||
          r.classSubject?.toLowerCase().includes(filterBranch.toLowerCase()),
      );
    }
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (r) =>
          r.title.toLowerCase().includes(query) ||
          r.className?.toLowerCase().includes(query) ||
          r.classSubject?.toLowerCase().includes(query),
      );
    }
    return result;
  }, [classRequests, filterBranch, searchQuery]);
  // Thẻ thống kê không tính khoản đã huỷ, kể cả khi danh sách đang hiện chúng.
  const countedRequests = filteredClassRequests.filter((r) => r.status !== "cancelled");

  const filteredPendingPayments = useMemo(() => {
    let result = pendingCashPayments as PaymentWithStudent[];
    if (filterBranch) {
      result = result.filter(
        (p) =>
          p.studentId?.branchId === filterBranch ||
          p.branchName?.toLowerCase().includes(filterBranch.toLowerCase()),
      );
    }
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (p) =>
          p.studentId?.name?.toLowerCase().includes(query) ||
          p.studentId?.studentCode?.toLowerCase().includes(query) ||
          p.studentId?.email?.toLowerCase().includes(query),
      );
    }
    return result;
  }, [pendingCashPayments, filterBranch, searchQuery]);

  const filteredAllPayments = useMemo(() => {
    let result = allPayments as PaymentWithStudent[];
    if (filterBranch) {
      result = result.filter(
        (p) =>
          p.branchName?.toLowerCase().includes(filterBranch.toLowerCase()) ||
          p.studentId?.branchId === filterBranch,
      );
    }
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (p) =>
          p.studentId?.name?.toLowerCase().includes(query) ||
          p.studentId?.studentCode?.toLowerCase().includes(query) ||
          p.studentId?.email?.toLowerCase().includes(query) ||
          p._id.toLowerCase().includes(query),
      );
    }
    return result;
  }, [allPayments, filterBranch, searchQuery]);

  const filteredReconciliation = useMemo(() => {
    let result = reconciliation.items;
    if (filterBranch) {
      result = result.filter((p) =>
        p.branchName?.toLowerCase().includes(filterBranch.toLowerCase()),
      );
    }
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (p) =>
          p.studentId?.name?.toLowerCase().includes(query) ||
          p.studentId?.studentCode?.toLowerCase().includes(query) ||
          p.studentId?.email?.toLowerCase().includes(query) ||
          p._id.toLowerCase().includes(query),
      );
    }
    return result;
  }, [reconciliation.items, filterBranch, searchQuery]);

  const handleCreateRequest = async () => {
    if (!title) {
      const msg = "Vui lòng nhập tiêu đề";
      setError(msg);
      notify.warning(msg);
      return;
    }

    const classesToProcess =
      selectedClasses.length > 0
        ? classes.filter((c) => selectedClasses.includes(c._id))
        : filteredClasses;

    if (classesToProcess.length === 0) {
      const msg = "Vui lòng chọn ít nhất một lớp";
      setError(msg);
      notify.warning(msg);
      return;
    }

    // Số tiền để trống = dùng học phí lớp; nếu có nhập thì phải là số nguyên 1.000đ–1 tỷ.
    const effectivePeriod = (periodTouched ? periodKey : defaultPeriodKey(dueDate)).trim();
    const validationMsg =
      (amount !== "" ? amountError(amount) : null) ??
      (amount !== "" && (amount < MIN_AMOUNT || amount > MAX_AMOUNT)
        ? "Số tiền từ 1.000đ đến 1.000.000.000đ"
        : null) ??
      (effectivePeriod.length === 0 || effectivePeriod.length > 30
        ? "Kỳ thu cần từ 1 đến 30 ký tự"
        : null) ??
      futureDateError(dueDate, "Hạn thanh toán");
    if (validationMsg) {
      setError(validationMsg);
      notify.warning(validationMsg);
      return;
    }

    try {
      setError(null);
      setIsCreatingMultiple(true);

      let totalStudents = 0;
      let successCount = 0;
      const duplicateClasses: string[] = [];

      for (const cls of classesToProcess) {
        try {
          const result = await createClassPaymentRequest(
            {
              classId: cls._id,
              title,
              description: description || undefined,
              amount: amount ? Number(amount) : cls.fee || undefined,
              dueDate: dueDate || undefined,
              periodKey: effectivePeriod,
            },
            `${formKey}:${cls._id}`,
          );
          totalStudents += result.studentCount;
          successCount++;
        } catch (err) {
          if (
            err instanceof PaymentRequestApiError &&
            err.code === "PAYMENT_REQUEST_DUPLICATE_PERIOD"
          ) {
            duplicateClasses.push(cls.name);
          }
          logError(`Error creating request for class ${cls.name}:`, err);
        }
      }

      const failedCount = classesToProcess.length - successCount;
      const duplicateMsg = duplicateClasses.length
        ? `Lớp ${duplicateClasses.join(", ")} đã có khoản thu cho kỳ ${effectivePeriod}.`
        : "";
      if (successCount === 0) {
        const msg =
          duplicateMsg && duplicateClasses.length === failedCount
            ? duplicateMsg
            : `Không tạo được yêu cầu đóng tiền cho lớp nào (${failedCount} lớp lỗi). ${duplicateMsg || "Kiểm tra học phí của lớp hoặc nhập số tiền."}`;
        setError(msg);
        notify.error(msg);
        return;
      }
      if (failedCount > 0) {
        notify.warning(
          `Đã tạo ${successCount} yêu cầu cho ${totalStudents} học sinh; ${failedCount} lớp bị lỗi, chưa tạo. ${duplicateMsg}`.trim(),
        );
      } else {
        notify.success(
          `Đã tạo ${successCount} yêu cầu đóng tiền cho ${totalStudents} học sinh.`,
        );
      }
      setShowCreateForm(false);
      resetForm();
      fetchClassRequests(undefined, showCancelled);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "Có lỗi xảy ra";
      setError(errorMessage);
      notify.error(errorMessage);
    } finally {
      setIsCreatingMultiple(false);
    }
  };

  const resetForm = () => {
    setSelectedBranches([]);
    setSelectedGrades([]);
    setSelectedSubjects([]);
    setSelectedClasses([]);
    setTitle("");
    setDescription("");
    setAmount("");
    setDueDate("");
    setPeriodKey("");
    setPeriodTouched(false);
    setFormKey(newFormKey());
  };

  const handleViewStudents = async (requestId: string) => {
    try {
      const data = await getClassRequestStudents(requestId);
      setStudentsData(data);
      setViewingRequest(requestId);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Có lỗi xảy ra");
    }
  };

  /** FIN-01: huỷ khoản thu kèm lý do; 409 (đã huỷ) thì tải lại danh sách. */
  const handleCancelRequest = async (reason: string) => {
    if (!cancellingRequest) return;
    try {
      await cancelClassRequest(cancellingRequest._id, reason);
      notify.success("Đã huỷ khoản thu");
      setCancellingRequest(null);
      fetchClassRequests(undefined, showCancelled);
    } catch (err) {
      if (err instanceof PaymentRequestApiError && err.status === 409) {
        notify.warning(
          err.code === "PAYMENT_REQUEST_ALREADY_CANCELLED"
            ? "Khoản này đã được huỷ trước đó"
            : err.message,
        );
        setCancellingRequest(null);
        fetchClassRequests(undefined, showCancelled);
        return;
      }
      throw err; // hộp thoại hiện lỗi và cho thử lại
    }
  };

  /** Lần huỷ trước dừng giữa chừng: chạy lại để đóng nốt link và khoản còn mở. */
  const handleResumeCancel = async (id: string, reason?: string) => {
    setResumingCancelId(id);
    try {
      await cancelClassRequest(id, reason || "Huỷ nốt khoản còn sót");
      notify.success("Đã huỷ nốt các khoản và link còn mở");
    } catch (err) {
      if (
        err instanceof PaymentRequestApiError &&
        err.code === "PAYMENT_REQUEST_ALREADY_CANCELLED"
      ) {
        notify.success("Khoản này đã huỷ xong, không còn gì phải xử lý");
      } else {
        notify.error(err instanceof Error ? err.message : "Không huỷ được, vui lòng thử lại");
      }
    } finally {
      setResumingCancelId(null);
      fetchClassRequests(undefined, showCancelled);
    }
  };

  const handleConfirmCash = async (payment: PaymentWithStudent) => {
    const { name, studentCode } = payment.studentId ?? {};
    const confirmed = await confirm({
      title: `Trung tâm đã nhận đủ ${payment.amount.toLocaleString("vi-VN")} đ tiền mặt?`,
      description: `Học sinh: ${name || "chưa rõ tên"}${studentCode ? ` (${studentCode})` : ""}. Xác nhận rồi thì không hủy được nữa.`,
      confirmLabel: "Xác nhận đã nhận tiền",
    });
    if (!confirmed) return;

    try {
      await confirmCashPayment(payment._id);
      notify.success("Đã xác nhận thanh toán tiền mặt");
      fetchPendingCashPayments();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Có lỗi xảy ra");
    }
  };

  const handleCancelCash = async (reason: string) => {
    if (!cancellingCash) return;
    try {
      await cancelCashPayment(cancellingCash._id, reason);
      notify.success("Đã huỷ yêu cầu nộp tiền mặt");
      setCancellingCash(null);
      fetchAllPayments();
    } catch (err) {
      if (err instanceof PaymentApiError && (err.status === 409 || err.status === 404)) {
        // Admin khác đã xác nhận hoặc huỷ trước: làm mới danh sách.
        notify.warning("Yêu cầu này đã được xác nhận hoặc huỷ trước đó");
        setCancellingCash(null);
        fetchPendingCashPayments();
        return;
      }
      throw err; // hộp thoại hiện lỗi và cho thử lại
    }
  };

  const handleApproveException = async (request: ClassPaymentRequest) => {
    const confirmed = await confirm({
      title: "Duyệt ngoại lệ học bổng cho khoản thu này?",
      description: `${request.title} · ${request.className}`,
      confirmLabel: "Duyệt ngoại lệ",
    });
    if (!confirmed) return;

    try {
      await approveClassRequestException(request._id);
      notify.success("Đã duyệt ngoại lệ thành công");
      fetchClassRequests(undefined, showCancelled);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Có lỗi xảy ra");
    }
  };

  const handleRejectException = async (reason?: string) => {
    if (!rejectingException) return;
    setRejectingException(null);

    try {
      await rejectClassRequestException(rejectingException._id, reason);
      notify.success("Đã từ chối ngoại lệ và hủy yêu cầu");
      fetchClassRequests(undefined, showCancelled);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Có lỗi xảy ra");
    }
  };

  // Toggle select helpers
  const toggleBranch = (branchId: string) => {
    setSelectedBranches((prev) =>
      prev.includes(branchId)
        ? prev.filter((id) => id !== branchId)
        : [...prev, branchId],
    );
    setSelectedGrades([]);
    setSelectedSubjects([]);
    setSelectedClasses([]);
  };

  const toggleGrade = (grade: string) => {
    setSelectedGrades((prev) =>
      prev.includes(grade) ? prev.filter((g) => g !== grade) : [...prev, grade],
    );
    setSelectedSubjects([]);
    setSelectedClasses([]);
  };

  const toggleSubject = (subject: string) => {
    setSelectedSubjects((prev) =>
      prev.includes(subject)
        ? prev.filter((s) => s !== subject)
        : [...prev, subject],
    );
    setSelectedClasses([]);
  };

  const toggleClass = (classId: string) => {
    setSelectedClasses((prev) =>
      prev.includes(classId)
        ? prev.filter((id) => id !== classId)
        : [...prev, classId],
    );
  };

  const selectAllBranches = () => {
    setSelectedBranches(branches.map((b) => b._id));
  };

  const selectAllGrades = () => {
    setSelectedGrades(availableGrades as string[]);
  };

  const selectAllSubjects = () => {
    setSelectedSubjects(availableSubjects as string[]);
  };

  const selectAllClasses = () => {
    setSelectedClasses(filteredClasses.map((c) => c._id));
  };

  if (!user) return null;

  return (
    <>
      <div className="space-y-6">
        <div className="flex justify-end">
          <Button className="min-h-10" onClick={() => setShowCreateForm(true)}>
            <Plus className="w-4 h-4" />
            Tạo yêu cầu mới
          </Button>
        </div>

        {/* Tabs */}
        <div className="flex overflow-x-auto border-b">
          <button
            className={`shrink-0 whitespace-nowrap px-4 py-2 font-medium focus-visible:-outline-offset-2 ${
              activeTab === "requests"
                ? "text-blue-600 border-b-2 border-blue-600"
                : "text-gray-500"
            }`}
            onClick={() => setActiveTab("requests")}
          >
            📋 Yêu cầu đóng tiền
          </button>
          <button
            className={`shrink-0 whitespace-nowrap px-4 py-2 font-medium flex items-center gap-2 focus-visible:-outline-offset-2 ${
              activeTab === "cash"
                ? "text-blue-600 border-b-2 border-blue-600"
                : "text-gray-500"
            }`}
            onClick={() => setActiveTab("cash")}
          >
            💵 Chờ xác nhận
            {pendingCashPayments.length > 0 && (
              <span className="bg-red-500 text-white text-xs px-2 py-0.5 rounded-full">
                {pendingCashPayments.length}
              </span>
            )}
          </button>
          <button
            className={`shrink-0 whitespace-nowrap px-4 py-2 font-medium flex items-center gap-2 focus-visible:-outline-offset-2 ${
              activeTab === "history"
                ? "text-blue-600 border-b-2 border-blue-600"
                : "text-gray-500"
            }`}
            onClick={() => setActiveTab("history")}
          >
            📜 Lịch sử giao dịch
          </button>
          <button
            className={`shrink-0 whitespace-nowrap px-4 py-2 font-medium flex items-center gap-2 focus-visible:-outline-offset-2 ${
              activeTab === "reconciliation"
                ? "text-blue-600 border-b-2 border-blue-600"
                : "text-gray-500"
            }`}
            onClick={() => setActiveTab("reconciliation")}
          >
            ⚠️ Cần đối soát
            {reconciliation.items.length > 0 && (
              <span className="bg-red-500 text-white text-xs px-2 py-0.5 rounded-full">
                {reconciliation.items.length}
              </span>
            )}
          </button>
        </div>

        {/* Filter Bar */}
        <Card className="p-4">
          <div className="flex flex-wrap gap-4 items-center">
            <div className="flex items-center gap-2">
              <label className="text-sm font-medium text-gray-700">
                Cơ sở:
              </label>
              <select
                aria-label="Lọc theo cơ sở"
                value={filterBranch}
                onChange={(e) => setFilterBranch(e.target.value)}
                className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm"
              >
                <option value="">Tất cả cơ sở</option>
                {branches.map((branch) => (
                  <option key={branch._id} value={branch.name}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
              <Input
                placeholder="Tìm kiếm theo tên, mã học sinh, email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2"
                >
                  <X className="w-4 h-4 text-gray-500" />
                </button>
              )}
            </div>
            <Button
              variant="outline"
              onClick={() => setShowExportDebt(true)}
              className="border-emerald-600 text-emerald-700 hover:bg-emerald-50"
            >
              <FileSpreadsheet className="w-4 h-4 mr-2" />
              Xuất công nợ
            </Button>
          </div>
        </Card>

        {showExportDebt && (
          <ExportTuitionDebtDialog
            branches={branches.map((b) => ({ _id: b._id, name: b.name }))}
            classes={classes.map((c) => ({
              _id: c._id,
              name: c.name,
              branchId: getBranchId(c),
            }))}
            // Bộ lọc cơ sở của trang lưu theo tên, đổi ra mã để điền sẵn.
            defaultBranchId={branches.find((b) => b.name === filterBranch)?._id}
            onClose={() => setShowExportDebt(false)}
          />
        )}

        {/* Tab: Requests */}
        {activeTab === "requests" && (
          <>
            {/* Stats */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <Card className="p-4 bg-linear-to-br from-blue-500 to-indigo-600 text-white">
                <p className="text-sm opacity-90">Tổng yêu cầu</p>
                <p className="text-2xl font-bold">
                  {countedRequests.length}
                </p>
              </Card>
              <Card className="p-4 bg-linear-to-br from-green-500 to-emerald-600 text-white">
                <p className="text-sm opacity-90">Đã thu</p>
                <p className="text-2xl font-bold">
                  {countedRequests
                    .reduce((sum, r) => sum + r.totalCollected, 0)
                    .toLocaleString("vi-VN")}{" "}
                  đ
                </p>
              </Card>
              <Card className="p-4 bg-linear-to-br from-yellow-500 to-orange-500 text-white">
                <p className="text-sm opacity-90">Chờ thanh toán</p>
                <p className="text-2xl font-bold">
                  {countedRequests.reduce(
                    (sum, r) => sum + r.totalStudents - r.paidCount,
                    0,
                  )}
                </p>
              </Card>
              <Card className="p-4 bg-linear-to-br from-purple-500 to-pink-600 text-white">
                <p className="text-sm opacity-90">Lớp học</p>
                <p className="text-2xl font-bold">{classes.length}</p>
              </Card>
            </div>

            {/* Requests List */}
            <Card className="p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-semibold text-gray-800">
                  Danh sách yêu cầu đóng tiền
                </h2>
                <label className="ml-auto mr-3 flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showCancelled}
                    onChange={(e) => setShowCancelled(e.target.checked)}
                  />
                  Hiện khoản đã huỷ
                </label>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fetchClassRequests(undefined, showCancelled)}
                >
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Làm mới
                </Button>
              </div>

              {requestsLoading ? (
                <div className="text-center py-12">
                  <Loader2 className="w-8 h-8 mx-auto animate-spin text-blue-600" />
                </div>
              ) : filteredClassRequests.length === 0 ? (
                <div className="text-center py-12 text-gray-500">
                  <p>Chưa có yêu cầu đóng tiền nào</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredClassRequests.map((req) => (
                    <div
                      key={req._id}
                      className="p-4 border rounded-xl bg-white"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1">
                          <h3 className="font-medium text-gray-900">
                            {req.title}
                          </h3>
                          <p className="text-sm text-gray-500">
                            {req.className}
                            {req.classSubject && ` - ${req.classSubject}`}
                          </p>
                          {(req.dueDate || req.periodKey) && (
                            <p className="text-xs text-gray-500 mt-1">
                              {req.periodKey && <>Kỳ thu: {req.periodKey}</>}
                              {req.periodKey && req.dueDate && " · "}
                              {req.dueDate && (
                                <>
                                  Hạn:{" "}
                                  {new Date(req.dueDate).toLocaleDateString(
                                    "vi-VN",
                                  )}
                                </>
                              )}
                            </p>
                          )}
                          {req.status === "cancelled" && (
                            <p className="text-xs text-gray-600 mt-1">
                              Đã huỷ
                              {typeof req.cancelledBy === "object" &&
                                req.cancelledBy?.name &&
                                ` bởi ${req.cancelledBy.name}`}
                              {req.cancelledAt &&
                                ` lúc ${new Date(req.cancelledAt).toLocaleString("vi-VN")}`}
                              {req.cancelReason && <> · Lý do: {req.cancelReason}</>}
                            </p>
                          )}
                        </div>

                        <div className="text-right">
                          <p className="font-semibold text-gray-900">
                            {req.amount.toLocaleString("vi-VN")} đ
                          </p>

                          <p className="text-xs mt-1">
                            {req.status === "pending_exception" ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">
                                Chờ duyệt ngoại lệ
                              </span>
                            ) : req.status === "active" ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                                Đang hoạt động
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">
                                Đã hủy
                              </span>
                            )}
                          </p>

                          {/* Progress */}
                          <div className="flex items-center gap-2 mt-2">
                            <div className="w-24 h-2 bg-gray-200 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-green-500"
                                style={{
                                  width: `${
                                    req.totalStudents > 0
                                      ? (req.paidCount / req.totalStudents) *
                                        100
                                      : 0
                                  }%`,
                                }}
                              />
                            </div>
                            <span className="text-sm text-gray-500">
                              {req.paidCount}/{req.totalStudents}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex gap-2 mt-4 pt-4 border-t">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleViewStudents(req._id)}
                        >
                          <Eye className="w-4 h-4 mr-1" />
                          Chi tiết
                        </Button>
                        {req.status === "cancelled" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            title="Dùng khi lần huỷ trước báo lỗi giữa chừng"
                            onClick={() => handleResumeCancel(req._id, req.cancelReason)}
                            disabled={resumingCancelId !== null}
                          >
                            {resumingCancelId === req._id ? "Đang xử lý..." : "Chạy lại việc huỷ"}
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-red-600 hover:bg-red-50"
                            onClick={() => setCancellingRequest(req)}
                            disabled={req.status !== "active"}
                          >
                            <Trash2 className="w-4 h-4 mr-1" />
                            Hủy
                          </Button>
                        )}

                        {req.status === "pending_exception" && (
                          <>
                            <Button
                              size="sm"
                              className="bg-green-700 hover:bg-green-800"
                              onClick={() => handleApproveException(req)}
                            >
                              Duyệt ngoại lệ
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-red-700 border-red-300 hover:bg-red-50"
                              onClick={() => setRejectingException(req)}
                            >
                              Từ chối ngoại lệ
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}

        {/* Tab: Cash Pending */}
        {activeTab === "cash" && (
          <Card className="p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-gray-800">
                Thanh toán tiền mặt chờ xác nhận
              </h2>
              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchPendingCashPayments()}
              >
                <RefreshCw className="w-4 h-4 mr-2" />
                Làm mới
              </Button>
            </div>

            {filteredPendingPayments.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                <CheckCircle className="w-12 h-12 mx-auto mb-3 text-green-500" />
                <p>Không có thanh toán chờ xác nhận</p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredPendingPayments.map((payment) => (
                  <div
                    key={payment._id}
                    className="flex flex-col gap-3 p-4 border rounded-xl sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="font-medium">
                        {payment.studentId?.name || "Học sinh"}
                      </p>
                      <p className="text-sm text-gray-500">
                        MSHS: {payment.studentId?.studentCode || "—"}
                      </p>
                      <p className="text-xs text-gray-500">
                        {new Date(payment.createdAt).toLocaleString("vi-VN")}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap sm:gap-4">
                      <p className="w-full text-xl font-bold sm:w-auto sm:whitespace-nowrap">
                        {payment.amount.toLocaleString("vi-VN")} đ
                      </p>
                      <Button
                        variant="outline"
                        onClick={() => setCancellingCash(payment)}
                        className="flex-1 whitespace-nowrap border-red-300 text-red-600 hover:bg-red-50 hover:text-red-700 sm:mr-4 sm:flex-none"
                      >
                        Huỷ yêu cầu
                      </Button>
                      <Button
                        onClick={() => handleConfirmCash(payment)}
                        className="flex-1 whitespace-nowrap bg-green-700 hover:bg-green-800 sm:flex-none"
                      >
                        <CheckCircle className="w-4 h-4 mr-2" />
                        Xác nhận
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {cancellingCash && (
              <CancelCashDialog
                target={cancellingCash}
                onConfirm={handleCancelCash}
                onClose={() => setCancellingCash(null)}
              />
            )}
          </Card>
        )}

        {rejectingException && (
          <RejectDialog
            title="Từ chối ngoại lệ và hủy khoản thu này?"
            description={`${rejectingException.title} · ${rejectingException.className}. Các khoản học sinh chưa đóng cũng bị hủy và không khôi phục được.`}
            confirmLabel="Từ chối và hủy khoản thu"
            onClose={() => setRejectingException(null)}
            onReject={handleRejectException}
          />
        )}

        {cancellingRequest && (
          <CancelClassRequestDialog
            target={cancellingRequest}
            onConfirm={handleCancelRequest}
            onClose={() => setCancellingRequest(null)}
          />
        )}

        {/* Tab: History */}
        {activeTab === "reconciliation" && (
          <ReconciliationTab
            items={filteredReconciliation}
            isLoading={reconciliation.isLoading}
            error={reconciliation.error}
            onReload={reconciliation.reload}
            onResolve={reconciliation.resolve}
          />
        )}

        {activeTab === "history" && (
          <div className="mb-4">
            {/* FIN-02: cùng khoảng ngày với danh sách giao dịch bên dưới */}
            <RevenueByMethod
              from={`${allPaymentsRange.from}T00:00:00.000+07:00`}
              to={`${allPaymentsRange.to}T23:59:59.999+07:00`}
              periodLabel={`Từ ${allPaymentsRange.from.split("-").reverse().join("/")} đến ${allPaymentsRange.to.split("-").reverse().join("/")}`}
            />
          </div>
        )}
        {activeTab === "history" && (
          <Card className="p-0 overflow-hidden">
            {/* Khoảng ngày giao dịch (mặc định 90 ngày gần nhất), lọc ở BE */}
            <div className="flex flex-wrap items-end gap-3 px-4 py-3 border-b border-gray-100">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Từ ngày
                </label>
                <Input
                  type="date"
                  value={allPaymentsRange.from}
                  max={allPaymentsRange.to}
                  onChange={(e) =>
                    e.target.value &&
                    fetchAllPayments({ ...allPaymentsRange, from: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Đến ngày
                </label>
                <Input
                  type="date"
                  value={allPaymentsRange.to}
                  min={allPaymentsRange.from}
                  onChange={(e) =>
                    e.target.value &&
                    fetchAllPayments({ ...allPaymentsRange, to: e.target.value })
                  }
                />
              </div>
              <Button
                variant="outline"
                onClick={() => fetchAllPayments(defaultPaymentsRange())}
              >
                90 ngày gần nhất
              </Button>
              <p className="text-xs text-gray-500">
                {filteredAllPayments.length} giao dịch
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50 text-gray-700 uppercase">
                  <tr>
                    <th className="px-4 py-3">Mã GD</th>
                    <th className="px-4 py-3">MSHS</th>
                    <th className="px-4 py-3">Học sinh</th>
                    <th className="px-4 py-3">Cơ sở</th>
                    <th className="px-4 py-3">Môn học</th>
                    <th className="px-4 py-3">Học phí</th>
                    <th className="px-4 py-3">Phương thức</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3">Thời gian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredAllPayments.map((p) => (
                    <tr key={p._id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-mono text-xs">
                        {p._id.slice(-8).toUpperCase()}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-blue-600 font-medium">
                        {p.studentId?.studentCode || "-"}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-gray-900">
                          {p.studentId?.name || "—"}
                        </p>
                        <p className="text-xs text-gray-500">
                          {p.studentId?.email}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-gray-700">
                        {p.branchName || "-"}
                      </td>
                      <td className="px-4 py-3 text-gray-700">
                        {p.subjectName || "-"}
                      </td>
                      <td className="px-4 py-3 font-bold">
                        {p.amount.toLocaleString("vi-VN")} đ
                      </td>
                      <td className="px-4 py-3">
                        {paymentMethodLabel(p.method)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${paymentStatusBadge(p.status).className}`}
                        >
                          {paymentStatusBadge(p.status).label}
                        </span>
                        {(p.status === "cancelled" || p.status === "failed") &&
                          p.failReason && (
                            <p
                              className="mt-1 max-w-55 text-xs text-gray-500 line-clamp-2"
                              title={p.failReason}
                            >
                              {p.failReason}
                            </p>
                          )}
                      </td>
                      <td className="px-4 py-3 text-gray-500">
                        {new Date(p.createdAt).toLocaleString("vi-VN")}
                      </td>
                    </tr>
                  ))}
                  {filteredAllPayments.length === 0 && (
                    <tr>
                      <td
                        colSpan={9}
                        className="text-center py-8 text-gray-500"
                      >
                        Chưa có giao dịch nào
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>

      {/* Create Form Modal */}
      {showCreateForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <Card className="max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6">
            <h2 className="text-xl font-bold mb-4">➕ Tạo yêu cầu đóng tiền</h2>

            {error && (
              <div className="bg-red-50 text-red-700 px-4 py-3 rounded-lg mb-4">
                {error}
              </div>
            )}

            <div className="space-y-4">
              {/* Branch Select */}
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-sm font-medium text-gray-700">
                    Chọn cơ sở
                  </label>
                  <button
                    type="button"
                    onClick={selectAllBranches}
                    className="text-xs text-blue-600 hover:underline"
                  >
                    Chọn tất cả
                  </button>
                </div>
                <div className="flex flex-wrap gap-2 p-3 border rounded-lg bg-gray-50 max-h-32 overflow-y-auto">
                  {branches.map((branch) => (
                    <button
                      key={branch._id}
                      type="button"
                      onClick={() => toggleBranch(branch._id)}
                      className={`px-3 py-1 rounded-full text-sm transition-colors ${
                        selectedBranches.includes(branch._id)
                          ? "bg-blue-600 text-white"
                          : "bg-white border border-gray-300 text-gray-700 hover:border-blue-400"
                      }`}
                    >
                      {branch.name}
                    </button>
                  ))}
                </div>
                {selectedBranches.length > 0 && (
                  <p className="text-xs text-gray-500 mt-1">
                    Đã chọn {selectedBranches.length} cơ sở
                  </p>
                )}
              </div>

              {/* Grade Select */}
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-sm font-medium text-gray-700">
                    Chọn khối
                  </label>
                  {availableGrades.length > 0 && (
                    <button
                      type="button"
                      onClick={selectAllGrades}
                      className="text-xs text-blue-600 hover:underline"
                    >
                      Chọn tất cả
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 p-3 border rounded-lg bg-gray-50 max-h-32 overflow-y-auto">
                  {availableGrades.length === 0 ? (
                    <p className="text-sm text-gray-500">
                      Chọn cơ sở trước để xem danh sách khối
                    </p>
                  ) : (
                    availableGrades.map((grade) => (
                      <button
                        key={grade}
                        type="button"
                        onClick={() => toggleGrade(grade as string)}
                        className={`px-3 py-1 rounded-full text-sm transition-colors ${
                          selectedGrades.includes(grade as string)
                            ? "bg-green-700 text-white"
                            : "bg-white border border-gray-300 text-gray-700 hover:border-green-400"
                        }`}
                      >
                        {grade}
                      </button>
                    ))
                  )}
                </div>
                {selectedGrades.length > 0 && (
                  <p className="text-xs text-gray-500 mt-1">
                    Đã chọn {selectedGrades.length} khối
                  </p>
                )}
              </div>

              {/* Subject Select */}
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-sm font-medium text-gray-700">
                    Chọn môn
                  </label>
                  {availableSubjects.length > 0 && (
                    <button
                      type="button"
                      onClick={selectAllSubjects}
                      className="text-xs text-blue-600 hover:underline"
                    >
                      Chọn tất cả
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 p-3 border rounded-lg bg-gray-50 max-h-32 overflow-y-auto">
                  {availableSubjects.length === 0 ? (
                    <p className="text-sm text-gray-500">
                      Chọn cơ sở/khối trước để xem danh sách môn
                    </p>
                  ) : (
                    availableSubjects.map((subject) => (
                      <button
                        key={subject}
                        type="button"
                        onClick={() => toggleSubject(subject as string)}
                        className={`px-3 py-1 rounded-full text-sm transition-colors ${
                          selectedSubjects.includes(subject as string)
                            ? "bg-purple-600 text-white"
                            : "bg-white border border-gray-300 text-gray-700 hover:border-purple-400"
                        }`}
                      >
                        {subject}
                      </button>
                    ))
                  )}
                </div>
                {selectedSubjects.length > 0 && (
                  <p className="text-xs text-gray-500 mt-1">
                    Đã chọn {selectedSubjects.length} môn
                  </p>
                )}
              </div>

              {/* Class Select */}
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-sm font-medium text-gray-700">
                    Chọn lớp (khóa học) <span className="text-red-500">*</span>
                  </label>
                  {filteredClasses.length > 0 && (
                    <button
                      type="button"
                      onClick={selectAllClasses}
                      className="text-xs text-blue-600 hover:underline"
                    >
                      Chọn tất cả ({filteredClasses.length} lớp)
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 p-3 border rounded-lg bg-gray-50 max-h-48 overflow-y-auto">
                  {filteredClasses.length === 0 ? (
                    <p className="text-sm text-gray-500">
                      Không có lớp nào phù hợp với bộ lọc
                    </p>
                  ) : (
                    filteredClasses.map((cls) => (
                      <button
                        key={cls._id}
                        type="button"
                        onClick={() => toggleClass(cls._id)}
                        className={`px-3 py-1.5 rounded-lg text-sm transition-colors text-left ${
                          selectedClasses.includes(cls._id)
                            ? "bg-indigo-600 text-white"
                            : "bg-white border border-gray-300 text-gray-700 hover:border-indigo-400"
                        }`}
                      >
                        <span className="font-medium">{cls.name}</span>
                        <span className="text-xs opacity-75 ml-1">
                          ({cls.studentIds?.length || 0} HS)
                        </span>
                      </button>
                    ))
                  )}
                </div>
                {selectedClasses.length > 0 ? (
                  <p className="text-xs text-gray-500 mt-1">
                    Đã chọn {selectedClasses.length} lớp
                  </p>
                ) : (
                  filteredClasses.length > 0 && (
                    <p className="text-xs text-amber-600 mt-1">
                      ⚠️ Nếu không chọn lớp cụ thể, sẽ tạo yêu cầu cho tất cả{" "}
                      {filteredClasses.length} lớp phù hợp
                    </p>
                  )
                )}
              </div>

              {/* Title */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Tiêu đề <span className="text-red-500">*</span>
                </label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: Học phí tháng 1/2026"
                />
              </div>

              {/* Description */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Mô tả
                </label>
                <Input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="VD: Thanh toán trước ngày 15"
                />
              </div>

              {/* Amount */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Số tiền (VNĐ) - để trống sẽ dùng học phí của từng lớp
                </label>
                <Input
                  type="text"
                  inputMode="numeric"
                  value={amount === "" ? "" : amount.toLocaleString("vi-VN")}
                  onChange={(e) => {
                    // FIN-03: chỉ nhận số nguyên, hiển thị có dấu phân cách hàng nghìn
                    const digits = e.target.value.replace(/\D/g, "").slice(0, 10);
                    setAmount(digits ? Number(digits) : "");
                  }}
                  placeholder="Nhập số tiền hoặc để trống"
                />
              </div>

              {/* Due Date */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Hạn thanh toán
                </label>
                <Input
                  type="date"
                  value={dueDate}
                  min={toLocalDateString()}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>

              {/* Period (FIN-03) */}
              <div>
                <label
                  htmlFor="payment-period-key"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
                  Kỳ thu
                </label>
                <Input
                  id="payment-period-key"
                  value={periodTouched ? periodKey : defaultPeriodKey(dueDate)}
                  maxLength={30}
                  onChange={(e) => {
                    setPeriodTouched(true);
                    setPeriodKey(e.target.value);
                  }}
                  placeholder="VD: 2027-01 hoặc HK1-2027"
                />
                <p className="text-xs text-gray-500 mt-1">
                  Mỗi lớp chỉ có một khoản thu cho mỗi kỳ. Mặc định theo tháng của hạn
                  thanh toán.
                </p>
              </div>

              {/* Preview */}
              <div className="bg-blue-50 rounded-lg p-4 text-sm">
                <p className="font-medium text-blue-900 mb-2">📊 Tóm tắt:</p>
                <p>
                  • Cơ sở:{" "}
                  {selectedBranches.length === 0
                    ? "Tất cả"
                    : `${selectedBranches.length} cơ sở`}
                </p>
                <p>
                  • Khối:{" "}
                  {selectedGrades.length === 0
                    ? "Tất cả"
                    : selectedGrades.join(", ")}
                </p>
                <p>
                  • Môn:{" "}
                  {selectedSubjects.length === 0
                    ? "Tất cả"
                    : selectedSubjects.join(", ")}
                </p>
                <p>
                  • Số lớp:{" "}
                  <strong>
                    {selectedClasses.length > 0
                      ? selectedClasses.length
                      : filteredClasses.length}
                  </strong>
                </p>
                <p>
                  • Tổng số học sinh:{" "}
                  <strong>{totalStudentsInSelectedClasses}</strong>
                </p>
                <p className="text-xs text-blue-700 mt-2">
                  💡 Học bổng sẽ được tự động áp dụng cho từng học sinh
                </p>
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setShowCreateForm(false);
                  resetForm();
                }}
              >
                Hủy
              </Button>
              <Button
                className="flex-1 bg-blue-600 hover:bg-blue-700"
                onClick={handleCreateRequest}
                disabled={requestsLoading || isCreatingMultiple}
              >
                {requestsLoading || isCreatingMultiple ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Đang tạo...
                  </>
                ) : (
                  "Tạo yêu cầu"
                )}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* View Students Modal */}
      {viewingRequest && studentsData && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <Card className="max-w-2xl w-full max-h-[80vh] overflow-y-auto p-6">
            <h2 className="text-xl font-bold mb-4">
              📊 Chi tiết trạng thái đóng tiền
            </h2>

            {/* Stats */}
            <div className="grid grid-cols-3 gap-4 mb-4">
              <div className="bg-gray-100 rounded-lg p-3 text-center">
                <p className="text-2xl font-bold">{studentsData.total}</p>
                <p className="text-sm text-gray-500">Tổng</p>
              </div>
              <div className="bg-green-100 rounded-lg p-3 text-center">
                <p className="text-2xl font-bold text-green-700">
                  {studentsData.paid}
                </p>
                <p className="text-sm text-green-600">Đã đóng</p>
              </div>
              <div className="bg-yellow-100 rounded-lg p-3 text-center">
                <p className="text-2xl font-bold text-yellow-700">
                  {studentsData.pending}
                </p>
                <p className="text-sm text-yellow-600">Chờ đóng</p>
              </div>
            </div>

            {/* Students Table */}
            <div className="border rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-2 text-left">MSHS</th>
                    <th className="px-4 py-2 text-left">Học sinh</th>
                    <th className="px-4 py-2 text-right">Số tiền</th>
                    <th className="px-4 py-2 text-center">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {studentsData.students.map((s) => (
                    <tr key={s._id} className="border-t">
                      <td className="px-4 py-2 font-mono text-xs text-blue-600">
                        {s.studentCode || "-"}
                      </td>
                      <td className="px-4 py-2">
                        <p className="font-medium">{s.studentName}</p>
                      </td>
                      <td className="px-4 py-2 text-right">
                        {s.finalAmount.toLocaleString("vi-VN")} đ
                        {s.scholarshipPercent > 0 && (
                          <span className="text-xs text-green-600 block">
                            -{s.scholarshipPercent}%
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-center">
                        {s.status === "paid" ? (
                          <span className="text-green-600">✓ Đã đóng</span>
                        ) : (
                          <span className="text-yellow-600">⏳ Chờ</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Button
              className="w-full mt-4"
              onClick={() => {
                setViewingRequest(null);
                setStudentsData(null);
              }}
            >
              Đóng
            </Button>
          </Card>
        </div>
      )}
    </>
  );
}
