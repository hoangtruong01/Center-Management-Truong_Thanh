import { Tag } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import type { LeaveRequest } from "@/lib/leave/api";
import { answerFrom, STATUS_TAG } from "@/lib/leave/text";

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
