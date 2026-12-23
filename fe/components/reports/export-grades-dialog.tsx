"use client";

/**
 * Hộp "Xuất bảng điểm": chọn lớp (nếu có nhiều lớp) và khoảng ngày chấm rồi tải file .xlsx.
 * - Giáo viên (tab Chấm bài): chọn trong các lớp mình dạy.
 * - Admin (tab Lớp học): mở từ 1 dòng lớp, chỉ chọn khoảng ngày.
 * BE: GET /reports/grades.xlsx?classId=&from=&to=
 */
import { useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { notify } from "@/lib/notify";
import { reportsService } from "@/lib/services/reports.service";
import type { ExportClassOption } from "@/components/reports/export-attendance-dialog";

interface ExportGradesDialogProps {
  classes: ExportClassOption[];
  defaultClassId?: string;
  onClose: () => void;
}

const fieldClass =
  "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-50";

export default function ExportGradesDialog({
  classes,
  defaultClassId,
  onClose,
}: ExportGradesDialogProps) {
  const [classId, setClassId] = useState(defaultClassId ?? classes[0]?._id ?? "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const singleClass = classes.length === 1;
  const selected = classes.find((c) => c._id === classId);
  const rangeInvalid = !!from && !!to && from > to;

  const handleClose = () => {
    if (!isExporting) onClose();
  };

  const submit = async () => {
    if (!selected || rangeInvalid) return;
    setIsExporting(true);
    setError(null);
    try {
      await reportsService.grades(selected._id, selected.name, {
        from: from || undefined,
        to: to || undefined,
      });
      notify.success("Đã xuất bảng điểm");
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
      aria-labelledby="export-grades-title"
      onKeyDown={(e) => e.key === "Escape" && handleClose()}
      onClick={(e) => e.stopPropagation()}
    >
      <Card className="w-full max-w-sm p-6 bg-white space-y-4">
        <h3
          id="export-grades-title"
          className="text-lg font-bold text-gray-900 flex items-center gap-2"
        >
          <FileSpreadsheet className="w-5 h-5 text-emerald-600" /> Xuất bảng điểm
        </h3>

        {singleClass ? (
          <p className="text-sm text-gray-700">
            Lớp: <span className="font-semibold">{classes[0].name}</span>
          </p>
        ) : (
          <div className="space-y-1">
            <label htmlFor="export-grades-class" className="text-sm font-medium text-gray-700">
              Lớp
            </label>
            {classes.length === 0 ? (
              <p className="text-sm text-gray-500">Bạn chưa phụ trách lớp nào.</p>
            ) : (
              <select
                id="export-grades-class"
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                disabled={isExporting}
                className={fieldClass}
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

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="export-grades-from" className="text-sm font-medium text-gray-700">
              Ngày chấm từ
            </label>
            <input
              id="export-grades-from"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              disabled={isExporting}
              className={fieldClass}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="export-grades-to" className="text-sm font-medium text-gray-700">
              Đến
            </label>
            <input
              id="export-grades-to"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              disabled={isExporting}
              className={fieldClass}
            />
          </div>
        </div>
        {rangeInvalid && (
          <p className="text-sm text-red-600">Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.</p>
        )}

        <p className="text-xs text-gray-500">
          Bỏ trống ngày để lấy toàn bộ. Mỗi học sinh một dòng, mỗi bài một cột, kèm trung bình theo
          loại và điểm trung bình chia đều (thang 10). Nhận xét của giáo viên nằm ở sheet riêng.
        </p>
        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={handleClose} disabled={isExporting}>
            Đóng
          </Button>
          <Button
            className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white"
            onClick={submit}
            disabled={!selected || rangeInvalid || isExporting}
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
