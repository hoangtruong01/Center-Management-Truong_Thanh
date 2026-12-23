"use client";

/**
 * Hộp "Xuất Excel điểm danh": chọn lớp + tháng rồi tải file .xlsx.
 * - Admin (tab Điểm danh): chọn lớp trong danh sách (đã lọc theo cơ sở đang chọn).
 * - Giáo viên / chi tiết 1 lớp: truyền 1 lớp duy nhất, chỉ chọn tháng.
 * BE: GET /reports/attendance.xlsx?classId=&month=YYYY-MM
 */
import { useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { notify } from "@/lib/notify";
import { currentMonth, reportsService } from "@/lib/services/reports.service";

export interface ExportClassOption {
  _id: string;
  name: string;
}

interface ExportAttendanceDialogProps {
  classes: ExportClassOption[];
  defaultClassId?: string;
  onClose: () => void;
}

export default function ExportAttendanceDialog({
  classes,
  defaultClassId,
  onClose,
}: ExportAttendanceDialogProps) {
  const [classId, setClassId] = useState(defaultClassId ?? classes[0]?._id ?? "");
  const [month, setMonth] = useState(currentMonth());
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const singleClass = classes.length === 1;
  const selected = classes.find((c) => c._id === classId);
  const monthValid = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);

  const handleClose = () => {
    if (!isExporting) onClose();
  };

  const submit = async () => {
    if (!selected || !monthValid) return;
    setIsExporting(true);
    setError(null);
    try {
      await reportsService.attendance(selected._id, month, selected.name);
      notify.success("Đã xuất file điểm danh");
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
      aria-labelledby="export-attendance-title"
      onKeyDown={(e) => e.key === "Escape" && handleClose()}
    >
      <Card className="w-full max-w-sm p-6 bg-white space-y-4">
        <h3 id="export-attendance-title" className="text-lg font-bold text-gray-900 flex items-center gap-2">
          <FileSpreadsheet className="w-5 h-5 text-emerald-600" /> Xuất Excel điểm danh
        </h3>

        {singleClass ? (
          <p className="text-sm text-gray-700">
            Lớp: <span className="font-semibold">{classes[0].name}</span>
          </p>
        ) : (
          <div className="space-y-1">
            <label htmlFor="export-att-class" className="text-sm font-medium text-gray-700">
              Lớp
            </label>
            {classes.length === 0 ? (
              <p className="text-sm text-gray-500">Không có lớp nào theo bộ lọc hiện tại.</p>
            ) : (
              <select
                id="export-att-class"
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                disabled={isExporting}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              >
                {classes.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        <div className="space-y-1">
          <label htmlFor="export-att-month" className="text-sm font-medium text-gray-700">
            Tháng
          </label>
          <input
            id="export-att-month"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            disabled={isExporting}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>

        <p className="text-xs text-gray-500">
          Mỗi học sinh một dòng, mỗi buổi trong tháng một cột (C/M/P/V), kèm tổng và tỉ lệ chuyên cần.
        </p>
        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={handleClose} disabled={isExporting}>
            Đóng
          </Button>
          <Button
            className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white"
            onClick={submit}
            disabled={!selected || !monthValid || isExporting}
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
