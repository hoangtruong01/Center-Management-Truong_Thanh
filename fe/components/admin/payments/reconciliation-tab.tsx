"use client";

/**
 * Tab "Cần đối soát" ở /admin/payments.
 * Liệt kê giao dịch cổng thanh toán đã nhận tiền nhưng không ghi được vào khoản phí
 * (trả trùng, hoặc trả vào giao dịch đã huỷ). Admin xử lý bên ngoài (hoàn tiền...)
 * rồi đánh dấu đã xử lý kèm ghi chú bắt buộc. Nút này chỉ ghi nhận, không tự hoàn tiền.
 *
 * API (chỉ admin):
 *   GET  /payments/admin/reconciliation
 *   POST /payments/admin/:id/reconciliation/resolve  { note, outcome, refundedAmount? }
 */
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle, RefreshCw } from "lucide-react";
import { OverviewLoading } from "@/components/overview/overview-ui";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import api from "@/lib/api";
import { notify } from "@/lib/notify";

export interface ReconciliationPayment {
  _id: string;
  amount: number;
  method: string;
  status: string;
  studentId?: { _id: string; name?: string; email?: string; studentCode?: string } | null;
  paidBy?: { _id: string; name?: string; email?: string } | null;
  branchName?: string;
  subjectName?: string;
  vnpTransactionNo?: string;
  paidAt?: string;
  succeededAt?: string;
  createdAt: string;
  updatedAt?: string;
  reconciliationNote?: string;
}

/** Kết quả đối soát gửi BE. refundedAmount chỉ có khi đã hoàn tiền. */
export interface ReconciliationResult {
  note: string;
  outcome: "kept" | "refunded";
  refundedAmount?: number;
}

const NOTE_MAX = 500;

export function paymentMethodLabel(method: string): string {
  switch (method) {
    case "PAYOS":
      return "PayOS";
    case "CASH":
      return "Tiền mặt";
    case "SCHOLARSHIP":
      return "Học bổng";
    case "FAKE":
      return "Thử nghiệm";
    default:
      return method;
  }
}

/** Mã ngắn hiển thị cho một giao dịch (8 ký tự cuối, giống tab Lịch sử). */
export const shortPaymentId = (id: string) => id.slice(-8).toUpperCase();

function errorMessage(err: unknown, fallback: string): string {
  const e = err as { response?: { data?: { message?: string | string[] } }; message?: string };
  const m = e?.response?.data?.message ?? e?.message;
  if (Array.isArray(m)) return m.join(", ");
  return m || fallback;
}

function reasonOf(p: ReconciliationPayment): { label: string; detail: string } {
  const note = p.reconciliationNote ?? "";
  if (note.startsWith("Trả trùng")) {
    // Ghi chú BE: "Trả trùng khoản phí với giao dịch <id 24 ký tự>. ..."
    const detail = note.replace(/[a-f0-9]{24}/gi, (id) => shortPaymentId(id));
    return { label: "Trả trùng", detail };
  }
  if (note.startsWith("Nhận tiền cho giao dịch đã ở trạng thái")) {
    return { label: "Trả vào giao dịch đã đóng", detail: note };
  }
  return { label: "Cần kiểm tra", detail: note || "Không có ghi chú từ hệ thống." };
}

/** Tải danh sách cần đối soát; trang cha dùng để hiện số đếm trên tab. */
export function useReconciliation(enabled: boolean) {
  const [items, setItems] = useState<ReconciliationPayment[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.get<ReconciliationPayment[]>("/payments/admin/reconciliation");
      setItems(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setError(errorMessage(err, "Không tải được danh sách cần đối soát"));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  const resolve = useCallback(async (id: string, result: ReconciliationResult) => {
    const res = await api.post<{ message?: string }>(
      `/payments/admin/${id}/reconciliation/resolve`,
      result,
    );
    setItems((prev) => prev.filter((p) => p._id !== id));
    return res.data?.message ?? "";
  }, []);

  return { items, isLoading, error, reload, resolve };
}

interface ReconciliationTabProps {
  items: ReconciliationPayment[];
  isLoading: boolean;
  error: string | null;
  onReload: () => void;
  /** Trả về câu thông báo của BE (có thể kèm khoản được mở lại hoặc còn nợ). */
  onResolve: (id: string, result: ReconciliationResult) => Promise<string>;
}

export default function ReconciliationTab({
  items,
  isLoading,
  error,
  onReload,
  onResolve,
}: ReconciliationTabProps) {
  const [resolving, setResolving] = useState<ReconciliationPayment | null>(null);
  const [note, setNote] = useState("");
  const [outcome, setOutcome] = useState<ReconciliationResult["outcome"] | null>(null);
  const [refund, setRefund] = useState<number | "">("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const openResolve = (p: ReconciliationPayment) => {
    setResolving(p);
    setNote("");
    setOutcome(null);
    setRefund(p.amount);
    setNoteError(null);
  };

  const closeResolve = () => {
    if (isSubmitting) return;
    setResolving(null);
  };

  const submitResolve = async () => {
    if (!resolving) return;
    if (!outcome) {
      setNoteError("Vui lòng chọn đã hoàn tiền hoặc giữ tiền");
      return;
    }
    if (outcome === "refunded" && (refund === "" || refund < 1 || refund > resolving.amount)) {
      setNoteError(`Số tiền hoàn từ 1đ đến ${resolving.amount.toLocaleString("vi-VN")}đ`);
      return;
    }
    const trimmed = note.trim();
    if (!trimmed) {
      setNoteError("Vui lòng ghi lại cách đã xử lý");
      return;
    }
    if (trimmed.length > NOTE_MAX) {
      setNoteError(`Ghi chú tối đa ${NOTE_MAX} ký tự`);
      return;
    }
    setIsSubmitting(true);
    setNoteError(null);
    try {
      const message = await onResolve(resolving._id, {
        note: trimmed,
        outcome,
        ...(outcome === "refunded" && refund !== "" ? { refundedAmount: refund } : {}),
      });
      notify.success(message || "Đã đánh dấu xử lý đối soát");
      setResolving(null);
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 404) {
        // Người khác đã xử lý trước: làm mới danh sách.
        notify.warning("Giao dịch này đã được xử lý trước đó. Danh sách đã được làm mới.");
        setResolving(null);
        onReload();
      } else {
        setNoteError(errorMessage(err, "Không lưu được, vui lòng thử lại"));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading && items.length === 0) {
    return (
      <Card className="overflow-hidden">
        <OverviewLoading>Đang tải giao dịch cần đối soát...</OverviewLoading>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="p-6 text-center space-y-3">
        <p className="text-red-600">{error}</p>
        <Button variant="outline" onClick={onReload}>
          <RefreshCw className="w-4 h-4 mr-2" /> Thử lại
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm text-gray-600">
          Giao dịch đã nhận tiền qua cổng thanh toán nhưng không ghi được vào khoản phí
          (trả trùng, hoặc trả vào giao dịch đã đóng). Hãy kiểm tra, hoàn tiền hoặc xử lý
          bên ngoài, rồi đánh dấu đã xử lý.
        </p>
        <Button variant="outline" size="sm" onClick={onReload} disabled={isLoading}>
          <RefreshCw className="w-4 h-4 mr-2" aria-hidden />
          {isLoading ? "Đang tải..." : "Làm mới"}
        </Button>
      </div>

      {items.length === 0 ? (
        <Card className="p-8 text-center text-gray-500">
          <CheckCircle className="w-8 h-8 mx-auto mb-2 text-green-500" />
          Không có giao dịch cần đối soát
        </Card>
      ) : (
        <Card className="p-0 divide-y divide-gray-100 overflow-hidden">
          {items.map((p) => {
            const reason = reasonOf(p);
            const paidTime = p.paidAt ?? p.succeededAt ?? p.updatedAt ?? p.createdAt;
            return (
              <div key={p._id} className="p-4 flex flex-col md:flex-row md:items-start gap-3">
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-800">
                      <AlertTriangle className="w-3 h-3" /> {reason.label}
                    </span>
                    <span className="font-mono text-xs text-gray-500">
                      Mã GD {shortPaymentId(p._id)}
                    </span>
                  </div>
                  <p className="font-medium text-gray-900">
                    {p.studentId?.name ?? "Không rõ học sinh"}
                    {p.studentId?.studentCode && (
                      <span className="ml-2 font-mono text-xs text-blue-600">
                        {p.studentId.studentCode}
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-gray-600">
                    {paymentMethodLabel(p.method)}
                    {p.branchName ? ` · ${p.branchName}` : ""}
                    {p.subjectName ? ` · ${p.subjectName}` : ""}
                    {` · ${new Date(paidTime).toLocaleString("vi-VN")}`}
                  </p>
                  {p.paidBy?.name && (
                    <p className="text-xs text-gray-500">Người trả: {p.paidBy.name}</p>
                  )}
                  {p.vnpTransactionNo && (
                    <p className="text-xs text-gray-500">
                      Mã tham chiếu cổng: <span className="font-mono">{p.vnpTransactionNo}</span>
                    </p>
                  )}
                  <p className="text-sm text-gray-700">Lý do: {reason.detail}</p>
                </div>
                <div className="flex md:flex-col items-end gap-2 shrink-0">
                  <p className="text-lg font-bold text-gray-900">
                    {p.amount.toLocaleString("vi-VN")} đ
                  </p>
                  <Button size="sm" onClick={() => openResolve(p)}>
                    Đánh dấu đã xử lý
                  </Button>
                </div>
              </div>
            );
          })}
        </Card>
      )}

      {resolving && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reconcile-title"
        >
          <Card className="w-full max-w-md p-6 bg-white space-y-4">
            <div>
              <h3 id="reconcile-title" className="text-lg font-bold text-gray-900">
                Xử lý đối soát
              </h3>
              <p className="text-sm text-gray-600">
                {resolving.amount.toLocaleString("vi-VN")} đ ·{" "}
                {resolving.studentId?.name ?? "Không rõ học sinh"} · Mã GD{" "}
                {shortPaymentId(resolving._id)}
              </p>
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium text-gray-700">
                Kết quả <span className="text-red-500">*</span>
              </legend>
              {(
                [
                  ["refunded", "Đã hoàn tiền", "Trừ khỏi doanh thu. Hoàn toàn bộ thì khoản phí đã trả bằng giao dịch này mở lại thành còn nợ"],
                  ["kept", "Giữ tiền", "Tính đủ vào doanh thu, dùng để trả khoản phí còn nợ của giao dịch"],
                ] as const
              ).map(([value, label, hint]) => (
                <label
                  key={value}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm ${outcome === value ? "border-blue-500 bg-blue-50" : "border-gray-300"}`}
                >
                  <input
                    type="radio"
                    name="reconcile-outcome"
                    value={value}
                    checked={outcome === value}
                    onChange={() => {
                      setOutcome(value);
                      setNoteError(null);
                    }}
                  />
                  <span>
                    <span className="font-medium text-gray-900">{label}</span>
                    <span className="block text-xs text-gray-500">{hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {outcome === "refunded" && (
              <div className="space-y-1">
                <label htmlFor="reconcile-refund" className="text-sm font-medium text-gray-700">
                  Số tiền đã hoàn (đ)
                </label>
                <input
                  id="reconcile-refund"
                  type="text"
                  inputMode="numeric"
                  value={refund === "" ? "" : refund.toLocaleString("vi-VN")}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, "").slice(0, 12);
                    setRefund(digits ? Number(digits) : "");
                  }}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <p className="text-xs text-gray-500">Mặc định hoàn toàn bộ. Hoàn một phần chỉ áp dụng cho phần tiền không trả cho khoản phí nào.</p>
              </div>
            )}
            <div className="space-y-1">
              <label htmlFor="reconcile-note" className="text-sm font-medium text-gray-700">
                Cách đã xử lý <span className="text-red-500">*</span>
              </label>
              <textarea
                id="reconcile-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                maxLength={NOTE_MAX}
                placeholder="VD: Đã hoàn 1.500.000đ qua chuyển khoản ngày 23/12"
                aria-invalid={!!noteError}
                className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${noteError ? "border-red-500" : "border-gray-300"}`}
              />
              <div className="flex justify-between text-xs">
                <span className="text-red-600">{noteError}</span>
                <span className="text-gray-500">
                  {note.trim().length}/{NOTE_MAX}
                </span>
              </div>
            </div>
            <p className="text-xs text-amber-700 bg-amber-50 rounded p-2">
              Hệ thống chỉ ghi nhận kết quả, không tự chuyển tiền hoàn cho phụ huynh.
            </p>
            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={closeResolve}
                disabled={isSubmitting}
              >
                Hủy
              </Button>
              <Button className="flex-1" onClick={submitResolve} disabled={isSubmitting}>
                {isSubmitting ? "Đang lưu..." : "Xác nhận đã xử lý"}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
