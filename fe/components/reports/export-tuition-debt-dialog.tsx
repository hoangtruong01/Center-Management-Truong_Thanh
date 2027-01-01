"use client";

/**
 * Hộp "Xuất công nợ học phí": chọn cơ sở, lớp, trạng thái, khoảng hạn nộp rồi tải file .xlsx.
 * Chỉ admin. Mở từ trang Thanh toán, cơ sở điền sẵn theo bộ lọc đang chọn.
 * BE: GET /reports/tuition-debt.xlsx?branchId=&classId=&status=&dueFrom=&dueTo=
 */
import { useMemo, useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { notify } from "@/lib/notify";
import {
  reportsService,
  type TuitionDebtStatus,
} from "@/lib/services/reports.service";

export interface DebtBranchOption {
  _id: string;
  name: string;
}

export interface DebtClassOption {
  _id: string;
  name: string;
  branchId: string;
}

interface ExportTuitionDebtDialogProps {
  branches: DebtBranchOption[];
  classes: DebtClassOption[];
  defaultBranchId?: string;
  onClose: () => void;
}

const STATUS_OPTIONS: { value: TuitionDebtStatus; label: string }[] = [
  { value: "all", label: "Tất cả" },
  { value: "unpaid", label: "Còn nợ" },
  { value: "overdue", label: "Quá hạn" },
  { value: "paid", label: "Đã đóng" },
];

const fieldClass =
  "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-50";

export default function ExportTuitionDebtDialog({
  branches,
  classes,
  defaultBranchId,
  onClose,
}: ExportTuitionDebtDialogProps) {
  const [branchId, setBranchId] = useState(defaultBranchId ?? "");
  const [classId, setClassId] = useState("");
  const [status, setStatus] = useState<TuitionDebtStatus>("all");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const classOptions = useMemo(
    () =>
      classes
        .filter((c) => !branchId || c.branchId === branchId)
        .sort((a, b) => a.name.localeCompare(b.name, "vi")),
    [classes, branchId],
  );
  const rangeInvalid = !!dueFrom && !!dueTo && dueFrom > dueTo;

  const handleClose = () => {
    if (!isExporting) onClose();
  };

  const submit = async () => {
    if (rangeInvalid) return;
    setIsExporting(true);
    setError(null);
    try {
      await reportsService.tuitionDebt(
        {
          branchId: branchId || undefined,
          classId: classId || undefined,
          status,
          dueFrom: dueFrom || undefined,
          dueTo: dueTo || undefined,
        },
        branches.find((b) => b._id === branchId)?.name,
      );
      notify.success("Đã xuất file công nợ học phí");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không xuất được báo cáo");
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-debt-title"
      onKeyDown={(e) => e.key === "Escape" && handleClose()}
    >
      <Card className="w-full max-w-md p-6 bg-white space-y-4">
        <h3
          id="export-debt-title"
          className="text-lg font-bold text-gray-900 flex items-center gap-2"
        >
          <FileSpreadsheet className="w-5 h-5 text-emerald-600" /> Xuất công nợ học phí
        </h3>

        <div className="space-y-1">
          <label htmlFor="export-debt-branch" className="text-sm font-medium text-gray-700">
            Cơ sở
          </label>
          <select
            id="export-debt-branch"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setClassId("");
            }}
            disabled={isExporting}
            className={fieldClass}
          >
            <option value="">Tất cả cơ sở</option>
            {branches.map((b) => (
              <option key={b._id} value={b._id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="export-debt-class" className="text-sm font-medium text-gray-700">
            Lớp
          </label>
          <select
            id="export-debt-class"
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            disabled={isExporting}
            className={fieldClass}
          >
            <option value="">Tất cả lớp</option>
            {classOptions.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="export-debt-status" className="text-sm font-medium text-gray-700">
            Trạng thái
          </label>
          <select
            id="export-debt-status"
            value={status}
            onChange={(e) => setStatus(e.target.value as TuitionDebtStatus)}
            disabled={isExporting}
            className={fieldClass}
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="export-debt-from" className="text-sm font-medium text-gray-700">
              Hạn nộp từ
            </label>
            <input
              id="export-debt-from"
              type="date"
              value={dueFrom}
              onChange={(e) => setDueFrom(e.target.value)}
              disabled={isExporting}
              className={fieldClass}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="export-debt-to" className="text-sm font-medium text-gray-700">
              Đến
            </label>
            <input
              id="export-debt-to"
              type="date"
              value={dueTo}
              onChange={(e) => setDueTo(e.target.value)}
              disabled={isExporting}
              className={fieldClass}
            />
          </div>
        </div>
        {rangeInvalid && (
          <p className="text-sm text-red-600">Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.</p>
        )}

        <p className="text-xs text-gray-500">
          File gồm 2 sheet: Tổng hợp (theo lớp, cộng theo cơ sở, tỉ lệ thu, nợ quá hạn) và Chi tiết
          (từng khoản phí của từng học sinh). Khoản đã huỷ chỉ có trong file nếu em đó đã đóng tiền.
        </p>
        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={handleClose} disabled={isExporting}>
            Đóng
          </Button>
          <Button
            className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white"
            onClick={submit}
            disabled={rangeInvalid || isExporting}
          >
            {isExporting ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Đang xuất...
              </>
            ) : (
              "Tải file Excel"
            )}
          </Button>
        </div>
      </Card>
    </div>
  );
}
