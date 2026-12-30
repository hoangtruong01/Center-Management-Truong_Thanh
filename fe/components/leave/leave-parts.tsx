import { Tag } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import RejectDialog from "@/components/ui/reject-dialog";
import type { LeaveRequest } from "@/lib/leave/api";
import { answerFrom, STATUS_TAG } from "@/lib/leave/text";
import type { useReviewLeave } from "@/lib/leave/use-review-leave";
import { notify } from "@/lib/notify";
import { openPrivateFile } from "@/lib/services/submission-files";
import { cn } from "@/lib/utils";

export function LeaveStatusTag({ leave }: { leave: LeaveRequest }) {
  const { tone, label } = STATUS_TAG[leave.status];
  return <Tag tone={tone}>{label}</Tag>;
}

/** Lý do không duyệt; học sinh không nhận được phần này. */
export function LeaveAnswer({ leave }: { leave: LeaveRequest }) {
  if (leave.status !== "rejected" || !leave.rejectReason) return null;
  return (
    <p className="wrap-break-word whitespace-pre-line rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
      <b>{answerFrom(leave)}</b> {leave.rejectReason}
    </p>
  );
}

export function CancelLeaveButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="outline"
      className="min-h-10 border-red-300 text-red-700 hover:bg-red-50"
      disabled={busy}
      onClick={onClick}
    >
      {busy ? "Đang hủy..." : "Hủy đơn"}
    </Button>
  );
}

/** Ảnh kèm đơn, mỗi ảnh mở ở thẻ mới. */
export function LeaveImages({ leave: { images, student } }: { leave: LeaveRequest }) {
  if (images.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      {images.map((image, i) => (
        <Button
          key={image._id}
          type="button"
          variant="outline"
          className="min-h-10"
          aria-label={`Xem ảnh ${i + 1} trong đơn của ${student?.name ?? "học sinh"}`}
          onClick={() =>
            openPrivateFile(`/leave-requests/images/${image._id}`, "anh-kem").catch((err: Error) =>
              notify.error(err.message),
            )
          }
        >
          Xem ảnh {i + 1}
        </Button>
      ))}
    </div>
  );
}

type Review = ReturnType<typeof useReviewLeave>;

/** "Từ chối" và "Duyệt". Bấm duyệt là xong, không hỏi lại. */
export function ReviewButtons({
  leave,
  review: { busyId, approve, askReject },
  approveLabel = "Duyệt",
  className,
}: {
  leave: LeaveRequest;
  review: Review;
  approveLabel?: string;
  className?: string;
}) {
  const name = leave.student?.name ?? "học sinh";
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className={cn("min-h-10 border-red-300 text-red-700 hover:bg-red-50", className)}
        aria-label={`Từ chối đơn của ${name}`}
        disabled={!!busyId}
        onClick={() => askReject(leave)}
      >
        Từ chối
      </Button>
      <Button
        type="button"
        className={cn("min-h-10", className)}
        aria-label={`Duyệt đơn của ${name}`}
        disabled={!!busyId}
        onClick={() => approve(leave)}
      >
        {busyId === leave._id ? "Đang gửi..." : approveLabel}
      </Button>
    </>
  );
}

export function RejectLeaveDialog({ review: { dialog } }: { review: Review }) {
  const { leave, onReject, ...rest } = dialog;
  return leave ? (
    <RejectDialog
      title={`Từ chối đơn của ${leave.student?.name ?? "học sinh"}?`}
      description="Phụ huynh sẽ đọc được lý do này. Nếu em không đến lớp, buổi đó tính là vắng."
      confirmLabel="Từ chối đơn"
      requiredText="Hãy ghi lý do từ chối."
      onReject={(reason) => reason && onReject(reason)}
      {...rest}
    />
  ) : null;
}
