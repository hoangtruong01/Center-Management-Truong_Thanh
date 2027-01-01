"use client";

/**
 * FIN-01.WEB: hộp xác nhận huỷ khoản thu của lớp.
 * API: DELETE /payment-requests/class/:id { reason } (chỉ admin), lý do 5–500 ký tự.
 * BE huỷ các khoản HS còn nợ, đóng giao dịch đang mở và huỷ link PayOS.
 * Đã huỷ trước đó thì BE trả 409 (trang gọi xử lý: tải lại danh sách).
 */
import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export interface CancelClassRequestTarget {
  _id: string;
  title: string;
  className: string;
  amount: number;
  totalStudents: number;
  paidCount: number;
  waivedCount?: number;
}

export const CANCEL_REASON_MIN = 5;
export const CANCEL_REASON_MAX = 500;

interface CancelClassRequestDialogProps {
  target: CancelClassRequestTarget;
  onConfirm: (reason: string) => Promise<void>;
  onClose: () => void;
}

export default function CancelClassRequestDialog({
  target,
  onConfirm,
  onClose,
}: CancelClassRequestDialogProps) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const trimmed = reason.trim();
  const tooShort = trimmed.length < CANCEL_REASON_MIN;
  // Em được miễn không phải đóng, huỷ khoản thu cũng không đổi.
  const payers = target.totalStudents - (target.waivedCount ?? 0);
  const unpaid = Math.max(payers - target.paidCount, 0);

  const handleClose = () => {
    if (!isSubmitting) onClose();
  };

  const submit = async () => {
    if (tooShort) {
      setError(`Vui lòng nhập lý do huỷ (ít nhất ${CANCEL_REASON_MIN} ký tự)`);
      return;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      await onConfirm(trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không huỷ được, vui lòng thử lại");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-class-request-title"
      onKeyDown={(e) => e.key === "Escape" && handleClose()}
    >
      <Card className="w-full max-w-md p-6 bg-white space-y-4">
        <div className="space-y-1">
          <h3 id="cancel-class-request-title" className="text-lg font-bold text-gray-900">
            Huỷ khoản thu
          </h3>
          <p className="text-sm text-gray-700">
            {target.title} · {target.className}
          </p>
          <p className="text-sm text-gray-700">
            Số tiền: <span className="font-semibold">{target.amount.toLocaleString("vi-VN")} đ</span>
            {" · "}Đã thu {target.paidCount}/{payers} học sinh
          </p>
        </div>

        <div className="flex gap-2 text-sm text-amber-800 bg-amber-50 rounded-lg p-3">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p>
              Huỷ {unpaid} khoản chưa thanh toán. Khoản đã thu{target.waivedCount ? " và khoản được miễn" : ""} giữ nguyên.
            </p>
            <p>
              Các link thanh toán đang mở sẽ bị vô hiệu. Nếu phụ huynh đã chuyển tiền,
              giao dịch sẽ vào mục <strong>Đối soát</strong>.
            </p>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="cancel-class-reason" className="text-sm font-medium text-gray-700">
            Lý do huỷ <span className="text-red-500">*</span>
          </label>
          <textarea
            id="cancel-class-reason"
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setError(null);
            }}
            rows={3}
            maxLength={CANCEL_REASON_MAX}
            autoFocus
            placeholder="Ví dụ: Tạo nhầm số tiền, lớp tạm dừng tháng này"
            disabled={isSubmitting}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <p className="text-right text-xs text-gray-500">
            {trimmed.length}/{CANCEL_REASON_MAX}
          </p>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={handleClose} disabled={isSubmitting}>
            Giữ lại
          </Button>
          <Button
            className="flex-1 bg-red-600 hover:bg-red-700 text-white"
            onClick={submit}
            disabled={tooShort || isSubmitting}
          >
            {isSubmitting ? "Đang huỷ..." : "Huỷ khoản thu"}
          </Button>
        </div>
      </Card>
    </div>
  );
}
