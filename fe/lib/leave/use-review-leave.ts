import { useState } from "react";
import { errorText } from "@/lib/approvals/requests";
import { approveLeave, isTakenLeave, rejectLeave, takenText, type LeaveRequest } from "@/lib/leave/api";
import { leaveChanged } from "@/lib/leave/updates";
import { notify } from "@/lib/notify";

interface ReviewOptions {
  /** Chờ xong (vd. dòng trượt ra) rồi các danh sách mới tải lại. */
  onAnswered?: (leave: LeaveRequest) => void | Promise<void>;
  /** Người khác xử lý trước. Không truyền thì báo bằng thông báo nổi. */
  onTaken?: (error: unknown, leave: LeaveRequest) => void;
}

/** Duyệt ngay, hoặc mở hộp ghi lý do rồi từ chối. */
export function useReviewLeave({ onAnswered, onTaken }: ReviewOptions = {}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<LeaveRequest | null>(null);
  const [error, setError] = useState("");

  /** `reason` có nghĩa là từ chối. */
  const answer = async (leave: LeaveRequest, reason?: string) => {
    if (busyId) return;
    const refuse = reason !== undefined;
    setBusyId(leave._id);
    setError("");
    try {
      const updated = await (refuse ? rejectLeave(leave._id, reason) : approveLeave(leave._id));
      setRejecting(null);
      notify.success(`${refuse ? "Đã từ chối" : "Đã duyệt"} đơn xin nghỉ của ${leave.student?.name ?? "học sinh"}`);
      await onAnswered?.(updated);
      leaveChanged();
    } catch (e) {
      if (isTakenLeave(e)) {
        setRejecting(null);
        if (onTaken) onTaken(e, leave);
        else notify.warning(takenText(e), 5000);
        leaveChanged();
      } else {
        const text = errorText(e, `Chưa ${refuse ? "từ chối" : "duyệt"} được đơn. Vui lòng thử lại.`);
        if (refuse) setError(text);
        else notify.error(text);
      }
    } finally {
      setBusyId(null);
    }
  };

  return {
    busyId,
    approve: (leave: LeaveRequest) => void answer(leave),
    askReject: (leave: LeaveRequest) => {
      setError("");
      setRejecting(leave);
    },
    /** Cho RejectLeaveDialog. */
    dialog: {
      leave: rejecting,
      busy: !!busyId,
      error,
      onReject: (reason: string) => rejecting && void answer(rejecting, reason),
      onClose: () => setRejecting(null),
    },
  };
}
