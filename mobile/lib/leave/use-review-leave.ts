import { useState } from "react";
import { Alert, Platform } from "react-native";
import { showDone } from "@/lib/stores/done-store";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useRequestsStore } from "@/lib/stores/requests-store";
import { approveLeave, isTakenLeave, leaveError, rejectLeave, takenText, type LeaveRequest } from "./api";

/** The admin's list behind the request: the answered one leaves it, or it is loaded again. */
function tellAdminList(leave: LeaveRequest | null, error?: unknown) {
  if (useAuthStore.getState().user?.role !== "admin") return;
  const store = useRequestsStore.getState();
  if (!leave) return void store.handleTaken(error);
  const row = store.items.find((r) => r._id === leave._id);
  if (row) store.done({ ...row, status: leave.status, note: leave.rejectReason, leave });
  else void store.loadCounts();
}

/** Approve or refuse. `onDone` runs after an answer, also when someone else answered first. */
export function useReviewLeave(onDone: () => void) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<LeaveRequest | null>(null);
  const [error, setError] = useState<string | null>(null);

  const answer = async (leave: LeaveRequest, reason?: string) => {
    if (busyId) return;
    setBusyId(leave._id);
    setError(null);
    const refuse = reason !== undefined;
    try {
      const updated = refuse ? await rejectLeave(leave._id, reason) : await approveLeave(leave._id);
      setRejecting(null);
      tellAdminList(updated);
      showDone(`${refuse ? "Đã từ chối" : "Đã duyệt"} đơn xin nghỉ của ${leave.student?.name ?? "học sinh"}`);
      onDone();
    } catch (e) {
      if (isTakenLeave(e)) {
        setRejecting(null);
        tellAdminList(null, e);
        const say = () => Alert.alert("Đơn đã được xử lý", takenText(e));
        // iOS cannot show a message while the sheet is closing
        if (refuse && Platform.OS === "ios") setTimeout(say, 450);
        else say();
        onDone();
      } else {
        const text = leaveError(e, "Vui lòng thử lại.");
        if (refuse) setError(text);
        else Alert.alert("Chưa duyệt được đơn", text);
      }
    } finally {
      setBusyId(null);
    }
  };

  return {
    busyId,
    approve: (leave: LeaveRequest) => void answer(leave),
    askReject: (leave: LeaveRequest) => {
      setError(null);
      setRejecting(leave);
    },
    /** Props of RejectSheet. */
    sheet: {
      leave: rejecting,
      busy: !!busyId,
      error,
      onSubmit: (reason: string) => rejecting && void answer(rejecting, reason),
      onClose: () => setRejecting(null),
    },
  };
}
