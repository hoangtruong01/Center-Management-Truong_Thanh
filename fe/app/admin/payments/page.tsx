"use client";

import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useAuthStore } from "@/lib/stores/auth-store";
import { usePaymentRequestsStore } from "@/lib/stores/payment-requests-store";
import { usePaymentsStore, type AdminPayment } from "@/lib/stores/payments-store";
import { useBranchesStore } from "@/lib/stores/branches-store";
import { useClassesStore, type Class } from "@/lib/stores/classes-store";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import {
  Banknote,
  CheckCircle,
  ClipboardList,
  FileSpreadsheet,
  History,
  Plus,
  RefreshCw,
  Search,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import { notify } from "@/lib/notify";
import { removeRow } from "@/lib/remove-row";
import { toLocalDateString } from "@/lib/date";
import { plain } from "@/lib/text";
import { cn } from "@/lib/utils";
import { amountError, futureDateError } from "@/lib/validation";
import {
  isRecordId,
  MAX_SEARCH,
  setUrlFilter,
  useUrlFilter,
  useUrlSearch,
} from "@/lib/paging/url-query";
import ReconciliationTab, {
  useReconciliation,
} from "@/components/admin/payments/reconciliation-tab";
import CancelCashDialog from "@/components/admin/payments/cancel-cash-dialog";
import ClassRequestsTab from "@/components/admin/payments/class-requests-tab";
import PaymentHistoryTab from "@/components/admin/payments/payment-history-tab";
import { PaymentRequestApiError } from "@/lib/stores/payment-requests-store";
import ExportTuitionDebtDialog from "@/components/reports/export-tuition-debt-dialog";
import { PaymentApiError } from "@/lib/payment-config";
import { logError } from "@/lib/log";
import { loadOverCapCount } from "@/lib/scholarships/over-cap";
import OverCapNotice from "@/components/admin/payments/over-cap-notice";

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

/** Tab trên đường dẫn (?tab=); không ghi thì là tab đầu, Yêu cầu đóng tiền. */
type Tab = "requests" | "cash" | "history" | "reconciliation";
const isOtherTab = (value: string): value is Exclude<Tab, "requests"> =>
  value === "cash" || value === "history" || value === "reconciliation";
const TABS: { key: Tab; label: string; icon: LucideIcon }[] = [
  { key: "requests", label: "Yêu cầu đóng tiền", icon: ClipboardList },
  { key: "cash", label: "Chờ xác nhận", icon: Banknote },
  { key: "history", label: "Lịch sử giao dịch", icon: History },
  { key: "reconciliation", label: "Cần đối soát", icon: TriangleAlert },
];
/** Đổi tab giữ cơ sở và ô tìm; khoảng ngày và "Hiện khoản đã huỷ" là của riêng từng tab. */
const openTab = (tab: Tab) => setUrlFilter({ tab: tab === "requests" ? "" : tab });

/** Tab này lọc trên danh sách đã tải trọn: theo mã cơ sở lưu lúc tạo giao dịch, và theo học sinh. */
function matches(
  payment: Pick<AdminPayment, "_id" | "branchId"> & {
    studentId?: { name?: string; studentCode?: string; email?: string } | null;
  },
  q: string,
  branchId: string,
): boolean {
  if (branchId && payment.branchId !== branchId) return false;
  const { name = "", studentCode = "", email = "" } = payment.studentId ?? {};
  return plain([name, studentCode, email, payment._id].join(" ")).includes(plain(q));
}

export default function AdminPaymentRequestsPage() {
  const { user } = useAuthStore();
  const { createClassPaymentRequest } = usePaymentRequestsStore();
  const { pendingCashPayments, fetchPendingCashPayments, confirmCashPayment, cancelCashPayment, dropPendingCash } =
    usePaymentsStore();
  const confirm = useConfirm();
  const [cancellingCash, setCancellingCash] = useState<AdminPayment | null>(null);
  const { branches, fetchBranches } = useBranchesStore();
  const { classes, fetchClasses } = useClassesStore();
  /** Tăng khi vừa tạo khoản thu, để danh sách và các số tổng tải lại. */
  const [requestsVersion, reloadRequests] = useReducer((n: number) => n + 1, 0);

  /** Hộp đang chờ danh sách lớp. Chỉ mở khi đã có đủ lớp, để không tạo thiếu khoản thu. */
  const [openingDialog, setOpeningDialog] = useState<"create" | "export" | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

  // === Form state voi multi-select ===
  const [selectedBranches, setSelectedBranches] = useState<string[]>([]);
  const [selectedGrades, setSelectedGrades] = useState<string[]>([]);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState<number | "">("");
  const [amountMsg, setAmountMsg] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState("");
  // FIN-03: kỳ thu; chưa sửa tay thì lấy YYYY-MM theo hạn nộp (hoặc tháng này)
  const [periodKey, setPeriodKey] = useState("");
  const [periodTouched, setPeriodTouched] = useState(false);
  // FIN-03: mỗi lần mở form một khoá, gửi kèm Idempotency-Key để bấm lại không tạo trùng
  const [formKey, setFormKey] = useState(() => newFormKey());
  const [error, setError] = useState<string | null>(null);
  /** Lớp vừa tạo khoản thu mà vượt trần học bổng, đang chờ duyệt. */
  const [heldClasses, setHeldClasses] = useState<string[]>([]);
  const [isCreatingMultiple, setIsCreatingMultiple] = useState(false);

  const { q, text: searchText, setText: setSearchText } = useUrlSearch();
  const branchId = useUrlFilter("branchId", isRecordId);
  const activeTab: Tab = useUrlFilter("tab", isOtherTab) || "requests";
  const [showExportDebt, setShowExportDebt] = useState(false);
  const isAdmin = user?.role === "admin";
  const reconciliation = useReconciliation(isAdmin);

  useEffect(() => {
    if (!isAdmin) return;
    void fetchPendingCashPayments();
    void fetchBranches();
  }, [isAdmin, fetchPendingCashPayments, fetchBranches]);

  const openWithClasses = async (dialog: "create" | "export") => {
    setOpeningDialog(dialog);
    try {
      await fetchClasses();
      (dialog === "create" ? setShowCreateForm : setShowExportDebt)(true);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Lỗi khi tải danh sách lớp học");
    } finally {
      setOpeningDialog(null);
    }
  };

  // === Computed values cho cascade filters ===
  const getBranchId = (cls: Class): string => {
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

  /** Lớp sẽ được tạo khoản thu. Chưa chọn lớp nào thì lấy tất cả lớp đang hiện. */
  const targetClasses = useMemo(
    () =>
      selectedClasses.length > 0
        ? classes.filter((c) => selectedClasses.includes(c._id))
        : filteredClasses,
    [classes, selectedClasses, filteredClasses],
  );
  const targetStudentCount = targetClasses.reduce((sum, c) => sum + (c.studentIds?.length || 0), 0);

  const shownCashPayments = pendingCashPayments.filter((p) => matches(p, q, branchId));
  const shownReconciliation = reconciliation.items.filter((p) => matches(p, q, branchId));

  const handleCreateRequest = async () => {
    const wrongAmount =
      amountError(amount) ??
      (Number(amount) < MIN_AMOUNT || Number(amount) > MAX_AMOUNT
        ? "Số tiền từ 1.000đ đến 1.000.000.000đ"
        : null);
    setAmountMsg(wrongAmount);

    if (!title) {
      const msg = "Vui lòng nhập tiêu đề";
      setError(msg);
      notify.warning(msg);
      return;
    }

    if (targetClasses.length === 0) {
      const msg = "Vui lòng chọn ít nhất một lớp";
      setError(msg);
      notify.warning(msg);
      return;
    }

    if (wrongAmount) {
      setError(null);
      document.getElementById("payment-amount")?.focus();
      return;
    }

    const effectivePeriod = (periodTouched ? periodKey : defaultPeriodKey(dueDate)).trim();
    const validationMsg =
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
      const overCapClasses: string[] = [];
      /** Câu server báo cho các lớp không tạo được, vd. vượt trần học bổng. */
      const reasons = new Set<string>();

      for (const cls of targetClasses) {
        try {
          const result = await createClassPaymentRequest(
            {
              classId: cls._id,
              title,
              description: description || undefined,
              amount: Number(amount),
              dueDate: dueDate || undefined,
              periodKey: effectivePeriod,
            },
            `${formKey}:${cls._id}`,
          );
          totalStudents += result.studentCount;
          successCount++;
          if (result.classRequest.status === "pending_exception") overCapClasses.push(cls.name);
        } catch (err) {
          if (
            err instanceof PaymentRequestApiError &&
            err.code === "PAYMENT_REQUEST_DUPLICATE_PERIOD"
          ) {
            duplicateClasses.push(cls.name);
          } else if (err instanceof Error) {
            reasons.add(err.message);
          }
          logError(`Error creating request for class ${cls.name}:`, err);
        }
      }

      const failedCount = targetClasses.length - successCount;
      const duplicateMsg = duplicateClasses.length
        ? `Lớp ${duplicateClasses.join(", ")} đã có khoản thu cho kỳ ${effectivePeriod}.`
        : "";
      if (successCount === 0) {
        const msg =
          duplicateMsg && duplicateClasses.length === failedCount
            ? duplicateMsg
            : `Không tạo được yêu cầu đóng tiền cho lớp nào (${failedCount} lớp lỗi). ${[duplicateMsg, ...reasons].filter(Boolean).join(" ") || "Vui lòng thử lại."}`;
        setError(msg);
        notify.error(msg);
        return;
      }
      if (failedCount > 0) {
        notify.warning(
          `Đã tạo ${successCount} yêu cầu cho ${totalStudents} học sinh; ${failedCount} lớp bị lỗi, chưa tạo. ${[duplicateMsg, ...reasons].filter(Boolean).join(" ")}`.trim(),
        );
      } else {
        notify.success(
          `Đã tạo ${successCount} yêu cầu đóng tiền cho ${totalStudents} học sinh.`,
        );
      }
      setHeldClasses(overCapClasses);
      if (overCapClasses.length > 0) void loadOverCapCount();
      setShowCreateForm(false);
      resetForm();
      reloadRequests();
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
    setAmountMsg(null);
    setDueDate("");
    setPeriodKey("");
    setPeriodTouched(false);
    setFormKey(newFormKey());
  };

  const isFormFilled = Boolean(
    selectedBranches.length || selectedClasses.length || title.trim() || description.trim() || amount !== "" || dueDate,
  );

  /** Đang tạo thì giữ hộp. Đã nhập dở thì hỏi trước, vì bấm ra ngoài hộp hoặc phím Esc cũng đóng. */
  const closeCreateForm = async () => {
    if (isCreatingMultiple) return;
    if (
      isFormFilled &&
      !(await confirm({
        title: "Đóng mà không tạo yêu cầu?",
        description: "Nội dung đã nhập sẽ mất.",
        confirmLabel: "Đóng, không tạo",
        danger: true,
      }))
    )
      return;
    setShowCreateForm(false);
    setError(null);
    resetForm();
  };

  /** Khoản tiền mặt đang gửi xác nhận: khoá nút để không gửi hai lần. */
  const [confirmingCashId, setConfirmingCashId] = useState<string | null>(null);
  const cashList = useRef<HTMLDivElement>(null);
  const removeCash = (id: string) =>
    removeRow(
      cashList.current?.querySelector<HTMLElement>(`[data-cash="${id}"]`),
      () => dropPendingCash(id),
      { rest: () => cashList.current },
    );

  const handleConfirmCash = async (payment: AdminPayment) => {
    const { name, studentCode } = payment.studentId ?? {};
    const confirmed = await confirm({
      title: `Trung tâm đã nhận đủ ${payment.amount.toLocaleString("vi-VN")} đ tiền mặt?`,
      description: `Học sinh: ${name || "chưa rõ tên"}${studentCode ? ` (${studentCode})` : ""}. Xác nhận rồi thì không hủy được nữa.`,
      confirmLabel: "Xác nhận đã nhận tiền",
    });
    if (!confirmed) return;

    setConfirmingCashId(payment._id);
    try {
      await confirmCashPayment(payment._id);
      notify.success("Đã xác nhận nhận tiền mặt");
      await removeCash(payment._id);
      fetchPendingCashPayments();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Có lỗi xảy ra");
    } finally {
      setConfirmingCashId(null);
    }
  };

  const handleCancelCash = async (reason: string) => {
    if (!cancellingCash) return;
    try {
      await cancelCashPayment(cancellingCash._id, reason);
      notify.success("Đã huỷ yêu cầu nộp tiền mặt");
      setCancellingCash(null);
      await removeCash(cancellingCash._id);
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
          <Button
            className="min-h-10"
            onClick={() => openWithClasses("create")}
            disabled={openingDialog !== null}
          >
            <Plus className="w-4 h-4" aria-hidden />
            {openingDialog === "create" ? "Đang mở..." : "Tạo yêu cầu mới"}
          </Button>
        </div>

        <OverCapNotice classNames={heldClasses} />

        {/* Tabs */}
        <div className="flex overflow-x-auto border-b">
          {TABS.map(({ key, label, icon }) => {
            const waiting =
              key === "cash" ? pendingCashPayments.length : key === "reconciliation" ? reconciliation.items.length : 0;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={activeTab === key}
                className={cn(
                  "flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2 font-medium focus-visible:-outline-offset-2",
                  activeTab === key ? "border-blue-600 text-blue-700" : "border-transparent text-gray-600 hover:text-gray-900",
                )}
                onClick={() => openTab(key)}
              >
                <Icon icon={icon} />
                {label}
                {waiting > 0 && (
                  <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs text-white">{waiting}</span>
                )}
              </button>
            );
          })}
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
                value={branchId}
                onChange={(e) => setUrlFilter({ branchId: e.target.value })}
                className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm"
              >
                <option value="">Tất cả cơ sở</option>
                {branches.map((branch) => (
                  <option key={branch._id} value={branch._id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex-1 relative min-w-50">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
              <Input
                placeholder={
                  activeTab === "requests"
                    ? "Tìm kiếm theo tên khoản thu, lớp, môn..."
                    : activeTab === "history"
                      ? "Tìm theo tên, mã học sinh hoặc số biên lai..."
                      : "Tìm kiếm theo tên, mã học sinh, email..."
                }
                aria-label={
                  activeTab === "requests"
                    ? "Tìm kiếm theo tên khoản thu, lớp, môn"
                    : activeTab === "history"
                      ? "Tìm theo tên, mã học sinh hoặc số biên lai"
                      : "Tìm kiếm theo tên, mã học sinh, email"
                }
                maxLength={MAX_SEARCH}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                className="pl-10"
              />
              {searchText && (
                <button
                  type="button"
                  aria-label="Xoá ô tìm kiếm"
                  onClick={() => setSearchText("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2"
                >
                  <X className="w-4 h-4 text-gray-500" />
                </button>
              )}
            </div>
            <Button
              variant="outline"
              onClick={() => openWithClasses("export")}
              disabled={openingDialog !== null}
              className="border-emerald-600 text-emerald-700 hover:bg-emerald-50"
            >
              <FileSpreadsheet className="w-4 h-4 mr-2" aria-hidden />
              {openingDialog === "export" ? "Đang mở..." : "Xuất công nợ"}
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
            defaultBranchId={branchId}
            onClose={() => setShowExportDebt(false)}
          />
        )}

        {activeTab === "requests" && (
          <ClassRequestsTab
            q={q}
            branchId={branchId}
            branchName={branches.find((b) => b._id === branchId)?.name}
            version={requestsVersion}
          />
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

            <div ref={cashList} className="overflow-x-clip outline-none [overflow-clip-margin:4px]">
            {shownCashPayments.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                <CheckCircle className="w-12 h-12 mx-auto mb-3 text-green-500" aria-hidden />
                {pendingCashPayments.length === 0 && (
                  <p className="font-bold text-gray-900">Đã xử lý hết</p>
                )}
                <p>Không có thanh toán chờ xác nhận</p>
              </div>
            ) : (
              <div className="space-y-4">
                {shownCashPayments.map((payment) => (
                  <div
                    key={payment._id}
                    data-cash={payment._id}
                    className="flex flex-col gap-3 p-4 border rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:flex-row sm:items-center sm:justify-between"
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
                        disabled={confirmingCashId === payment._id}
                        onClick={() => setCancellingCash(payment)}
                        className="flex-1 whitespace-nowrap border-red-300 text-red-600 hover:bg-red-50 hover:text-red-700 sm:mr-4 sm:flex-none"
                      >
                        Huỷ yêu cầu
                      </Button>
                      <Button
                        disabled={confirmingCashId === payment._id}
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
            </div>

            {cancellingCash && (
              <CancelCashDialog
                target={cancellingCash}
                onConfirm={handleCancelCash}
                onClose={() => setCancellingCash(null)}
              />
            )}
          </Card>
        )}

        {/* Tab: Reconciliation */}
        {activeTab === "reconciliation" && (
          <ReconciliationTab
            items={shownReconciliation}
            isLoading={reconciliation.isLoading}
            error={reconciliation.error}
            onReload={reconciliation.reload}
            onResolve={reconciliation.resolve}
          />
        )}

        {activeTab === "history" && <PaymentHistoryTab q={q} branchId={branchId} />}
      </div>

      {/* Create Form Modal */}
      {showCreateForm && (
        <Dialog open onOpenChange={closeCreateForm}>
          <DialogContent className="max-w-2xl">
            <DialogHeader className="mb-4 pr-10 text-left">
              <DialogTitle>Tạo yêu cầu đóng tiền</DialogTitle>
            </DialogHeader>

            {error && (
              <div role="alert" className="bg-red-50 text-red-700 px-4 py-3 rounded-lg mb-4">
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
                      aria-pressed={selectedBranches.includes(branch._id)}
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
                        aria-pressed={selectedGrades.includes(grade as string)}
                      onClick={() => toggleGrade(grade as string)}
                        className={`px-3 py-1 rounded-full text-sm transition-colors ${
                          selectedGrades.includes(grade as string)
                            ? "bg-blue-600 text-white"
                            : "bg-white border border-gray-300 text-gray-700 hover:border-blue-400"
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
                        aria-pressed={selectedSubjects.includes(subject as string)}
                      onClick={() => toggleSubject(subject as string)}
                        className={`px-3 py-1 rounded-full text-sm transition-colors ${
                          selectedSubjects.includes(subject as string)
                            ? "bg-blue-600 text-white"
                            : "bg-white border border-gray-300 text-gray-700 hover:border-blue-400"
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
                        aria-pressed={selectedClasses.includes(cls._id)}
                      onClick={() => toggleClass(cls._id)}
                        className={`px-3 py-1.5 rounded-lg text-sm transition-colors text-left ${
                          selectedClasses.includes(cls._id)
                            ? "bg-blue-600 text-white"
                            : "bg-white border border-gray-300 text-gray-700 hover:border-blue-400"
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
                    <p className="text-xs text-amber-700 mt-1">
                      Nếu không chọn lớp cụ thể, sẽ tạo yêu cầu cho tất cả{" "}
                      {filteredClasses.length} lớp phù hợp
                    </p>
                  )
                )}
              </div>

              {/* Title */}
              <div>
                <label htmlFor="payment-title" className="block text-sm font-medium text-gray-700 mb-1">
                  Tiêu đề <span className="text-red-500">*</span>
                </label>
                <Input
                  id="payment-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: Học phí tháng 1/2027"
                />
              </div>

              {/* Description */}
              <div>
                <label htmlFor="payment-description" className="block text-sm font-medium text-gray-700 mb-1">
                  Mô tả
                </label>
                <Input
                  id="payment-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="VD: Thanh toán trước ngày 15"
                />
              </div>

              {/* Amount */}
              <div>
                <label htmlFor="payment-amount" className="block text-sm font-medium text-gray-700 mb-1">
                  Số tiền (VNĐ) <span className="text-red-500">*</span>
                </label>
                <Input
                  id="payment-amount"
                  type="text"
                  inputMode="numeric"
                  value={amount === "" ? "" : amount.toLocaleString("vi-VN")}
                  onChange={(e) => {
                    // FIN-03: chỉ nhận số nguyên, hiển thị có dấu phân cách hàng nghìn
                    const digits = e.target.value.replace(/\D/g, "").slice(0, 10);
                    setAmount(digits ? Number(digits) : "");
                    setAmountMsg(null);
                  }}
                  aria-required
                  aria-invalid={!!amountMsg}
                  aria-describedby="payment-amount-error"
                  className={cn(amountMsg && "border-red-500")}
                  placeholder="Nhập số tiền"
                />
                <p id="payment-amount-error" role="alert" className="mt-1 text-[13px] text-red-700 empty:hidden">
                  {amountMsg}
                </p>
              </div>

              {/* Due Date */}
              <div>
                <label htmlFor="payment-due-date" className="block text-sm font-medium text-gray-700 mb-1">
                  Hạn thanh toán
                </label>
                <Input
                  id="payment-due-date"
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
                <p className="font-medium text-blue-900 mb-2">Tóm tắt</p>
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
                  <strong>{targetClasses.length}</strong>
                </p>
                <p>
                  • Tổng số học sinh:{" "}
                  <strong>{targetStudentCount}</strong>
                </p>
                <p className="text-xs text-blue-700 mt-2">
                  Học bổng sẽ được tự động áp dụng cho từng học sinh
                </p>
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <Button
                variant="outline"
                className="flex-1"
                disabled={isCreatingMultiple}
                onClick={closeCreateForm}
              >
                Hủy
              </Button>
              <Button
                className="flex-1 bg-blue-600 hover:bg-blue-700"
                onClick={handleCreateRequest}
                disabled={isCreatingMultiple}
              >
                {isCreatingMultiple
                  ? "Đang tạo..."
                  : targetClasses.length > 0
                    ? `Tạo yêu cầu cho ${targetClasses.length} lớp`
                    : "Tạo yêu cầu"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
