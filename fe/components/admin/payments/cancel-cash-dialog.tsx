"use client";

/**
 * Hộp xác nhận huỷ yêu cầu nộp tiền mặt đang chờ (tab "Tiền mặt chờ xác nhận").
 * API: POST /payments/cash/:id/cancel { reason } (chỉ admin).
 * BE chỉ huỷ được giao dịch còn pending_cash; đã được xác nhận/huỷ trước thì trả 409.
 * Lý do được lưu vào giao dịch và hiển thị cho phụ huynh/học sinh.
 */
import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export interface CancelCashTarget {
  _id: string;
  amount: number;
  createdAt: string;
  studentId?: { _id?: string; name?: string; studentCode?: string } | null;
  paidBy?: string | { _id?: string; name?: string } | null;
}

const REASON_MAX = 500;

const PRESET_REASONS = [
  "Phụ huynh chuyển sang thanh toán online",
  "Tạo nhầm yêu cầu",
] as const;

const OTHER = "other";

function payerLabel(target: CancelCashTarget): string | null {
  const payer = target.paidBy;
  if (!payer || typeof payer === "string") return null;
  if (!payer.name) return null;
  const isStudent =
    !!payer._id && !!target.studentId?._id && payer._id === target.studentId._id;
  return `${payer.name} (${isStudent ? "học sinh" : "phụ huynh"})`;
}

interface CancelCashDialogProps {
  target: CancelCashTarget;
  /** Ném lỗi có `status` (409 = đã được xử lý trước đó). */
  onConfirm: (reason: string) => Promise<void>;
  onClose: () => void;
}

export default function CancelCashDialog({
  target,
  onConfirm,
  onClose,
}: CancelCashDialogProps) {
  const [choice, setChoice] = useState<string>(PRESET_REASONS[0]);
  const [otherText, setOtherText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const reason = (choice === OTHER ? otherText : choice).trim();
  const canSubmit = reason.length > 0 && reason.length <= REASON_MAX && !isSubmitting;
  const payer = payerLabel(target);

  const handleClose = () => {
    if (!isSubmitting) onClose();
  };

  const submit = async () => {
    if (!reason) {
      setError("Vui lòng nhập lý do huỷ");
      return;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      await onConfirm(reason);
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
      aria-labelledby="cancel-cash-title"
      onKeyDown={(e) => e.key === "Escape" && handleClose()}
    >
      <Card className="w-full max-w-md p-6 bg-white space-y-4">
        <div className="space-y-1">
          <h3 id="cancel-cash-title" className="text-lg font-bold text-gray-900">
            Huỷ yêu cầu nộp tiền mặt
          </h3>
          <p className="text-sm text-gray-700">
            Học sinh: {target.studentId?.name || "Học sinh"}
            {target.studentId?.studentCode ? ` (${target.studentId.studentCode})` : ""}
          </p>
          <p className="text-sm text-gray-700">
            Số tiền: <span className="font-semibold">{target.amount.toLocaleString("vi-VN")} đ</span>
            {" · "}Tạo lúc {new Date(target.createdAt).toLocaleString("vi-VN")}
          </p>
          {payer && <p className="text-sm text-gray-700">Người tạo yêu cầu: {payer}</p>}
        </div>

        <div className="flex gap-2 text-sm text-amber-800 bg-amber-50 rounded-lg p-3">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>
            Chỉ huỷ khi trung tâm <strong>chưa nhận tiền</strong>. Nếu đã nhận tiền, hãy
            bấm &quot;Xác nhận&quot; thay vì huỷ.
          </p>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-gray-700 mb-1">
            Lý do huỷ <span className="text-red-500">*</span>
          </legend>
          {PRESET_REASONS.map((r) => (
            <label key={r} className="flex items-center gap-2 text-sm text-gray-800 cursor-pointer">
              <input
                type="radio"
                name="cancel-cash-reason"
                value={r}
                checked={choice === r}
                onChange={() => {
                  setChoice(r);
                  setError(null);
                }}
                disabled={isSubmitting}
              />
              {r}
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm text-gray-800 cursor-pointer">
            <input
              type="radio"
              name="cancel-cash-reason"
              value={OTHER}
              checked={choice === OTHER}
              onChange={() => {
                setChoice(OTHER);
                setError(null);
              }}
              disabled={isSubmitting}
            />
            Khác
          </label>
          {choice === OTHER && (
            <div className="space-y-1 pl-6">
              <textarea
                aria-label="Lý do khác"
                value={otherText}
                onChange={(e) => {
                  setOtherText(e.target.value);
                  setError(null);
                }}
                rows={2}
                maxLength={REASON_MAX}
                autoFocus
                placeholder="Nhập lý do huỷ"
                disabled={isSubmitting}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <p className="text-right text-xs text-gray-400">
                {otherText.trim().length}/{REASON_MAX}
              </p>
            </div>
          )}
          <p className="text-xs text-gray-500">Lý do sẽ hiển thị cho phụ huynh/học sinh.</p>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </fieldset>

        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={handleClose} disabled={isSubmitting}>
            Giữ lại
          </Button>
          <Button
            className="flex-1 bg-red-600 hover:bg-red-700 text-white"
            onClick={submit}
            disabled={!canSubmit}
          >
            {isSubmitting ? "Đang huỷ..." : "Huỷ yêu cầu"}
          </Button>
        </div>
      </Card>
    </div>
  );
}
