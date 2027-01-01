import { Eye, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/date";
import { feeDate } from "@/lib/payments/fees";
import type { ClassPaymentRequest } from "@/lib/stores/payment-requests-store";

const STATUS: Record<ClassPaymentRequest["status"], { label: string; look: string }> = {
  pending_exception: { label: "Chờ duyệt ngoại lệ", look: "bg-amber-100 text-amber-700" },
  active: { label: "Đang hoạt động", look: "bg-emerald-100 text-emerald-700" },
  cancelled: { label: "Đã hủy", look: "bg-gray-100 text-gray-700" },
};

interface ClassRequestRowProps {
  request: ClassPaymentRequest;
  /** Đang chạy lại việc huỷ của chính khoản này. */
  isResuming: boolean;
  /** Đang chạy lại việc huỷ của một khoản bất kỳ. */
  isResumeBusy: boolean;
  onView: () => void;
  onCancel: () => void;
  onResumeCancel: () => void;
  onApprove: () => void;
  onReject: () => void;
}

/** Một khoản thu của lớp. */
export default function ClassRequestRow({
  request: req,
  isResuming,
  isResumeBusy,
  onView,
  onCancel,
  onResumeCancel,
  onApprove,
  onReject,
}: ClassRequestRowProps) {
  const status = STATUS[req.status];
  // Em được miễn không tính vào số phải đóng.
  const payers = req.totalStudents - (req.waivedCount ?? 0);
  const paidPercent = payers > 0 ? (req.paidCount / payers) * 100 : req.waivedCount ? 100 : 0;

  return (
    <div className="p-4 border rounded-xl bg-white">
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1">
          <h3 className="font-medium text-gray-900">{req.title}</h3>
          <p className="text-sm text-gray-500">
            {req.className}
            {req.classSubject && ` - ${req.classSubject}`}
          </p>
          {(req.dueDate || req.periodKey) && (
            <p className="text-xs text-gray-500 mt-1">
              {req.periodKey && <>Kỳ thu: {req.periodKey}</>}
              {req.periodKey && req.dueDate && " · "}
              {req.dueDate && <>Hạn: {feeDate(req.dueDate)}</>}
            </p>
          )}
          {req.status === "cancelled" && (
            <p className="text-xs text-gray-600 mt-1">
              Đã huỷ
              {typeof req.cancelledBy === "object" && req.cancelledBy?.name && ` bởi ${req.cancelledBy.name}`}
              {req.cancelledAt && ` lúc ${formatDateTime(req.cancelledAt)}`}
              {req.cancelReason && <> · Lý do: {req.cancelReason}</>}
            </p>
          )}
        </div>

        <div className="text-right">
          <p className="font-semibold text-gray-900">{req.amount.toLocaleString("vi-VN")} đ</p>
          <p className="text-xs mt-1">
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full ${status.look}`}>
              {status.label}
            </span>
          </p>
          <div className="flex items-center gap-2 mt-2">
            <div className="w-24 h-2 bg-gray-200 rounded-full overflow-hidden">
              <div className="h-full bg-green-500" style={{ width: `${paidPercent}%` }} />
            </div>
            <span className="text-sm text-gray-500">
              {req.paidCount}/{payers} đã đóng
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t">
        <Button variant="outline" size="sm" onClick={onView}>
          <Eye className="w-4 h-4 mr-1" />
          Chi tiết
        </Button>
        {req.status === "cancelled" ? (
          <Button
            variant="outline"
            size="sm"
            title="Dùng khi lần huỷ trước báo lỗi giữa chừng"
            onClick={onResumeCancel}
            disabled={isResumeBusy}
          >
            {isResuming ? "Đang xử lý..." : "Chạy lại việc huỷ"}
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="text-red-600 hover:bg-red-50"
            onClick={onCancel}
            disabled={req.status !== "active"}
          >
            <Trash2 className="w-4 h-4 mr-1" />
            Hủy
          </Button>
        )}

        {req.status === "pending_exception" && (
          <>
            <Button size="sm" className="bg-green-700 hover:bg-green-800" onClick={onApprove}>
              Duyệt ngoại lệ
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-red-700 border-red-300 hover:bg-red-50"
              onClick={onReject}
            >
              Từ chối ngoại lệ
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
