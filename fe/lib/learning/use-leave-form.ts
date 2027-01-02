import { useRef, useState } from "react";
import { apiErrorCode } from "@/lib/api";
import { errorText } from "@/lib/approvals/requests";
import type { ChargeAction, LeaveReason } from "@/lib/learning/api";
import { reasonError, type ChargeActions } from "@/lib/learning/text";

interface LeaveError {
  text: string;
  /** Phải xử lý ở Thu học phí, mục Chờ xác nhận trước. */
  cashPending?: boolean;
}

interface LeaveFormOptions {
  reloadPreview: () => void;
  /** Em đã được cho rời lớp ở nơi khác. */
  onGone?: () => void;
}

/**
 * Phần chung của hộp rời lớp và hộp đổi trạng thái học: lý do, cách xử lý từng khoản chưa đóng, gửi đi.
 * Gửi lỗi thì giữ nguyên những gì đã nhập.
 */
export function useLeaveForm({ reloadPreview, onGone }: LeaveFormOptions) {
  const [reason, setReason] = useState<LeaveReason | "">("");
  const [note, setNote] = useState("");
  const [reasonMissing, setReasonMissing] = useState("");
  /** Tăng mỗi lần kiểm: bấm gửi lại mà vẫn thiếu thì vẫn cuộn tới câu báo. */
  const [reasonChecks, setReasonChecks] = useState(0);
  const [chosen, setChosen] = useState<ChargeActions>({});
  const [error, setError] = useState<LeaveError | null>(null);
  /** Máy chủ không nhận ngày đã chọn; hiện ngay dưới ô ngày. */
  const [dateError, setDateError] = useState("");
  const [isSending, setIsSending] = useState(false);
  /** Hai lần bấm liền nhau xảy ra trước khi nút kịp khoá. */
  const sending = useRef(false);

  const checkReason = () => {
    const message = reasonError(reason, note);
    setReasonMissing(message);
    setReasonChecks((n) => n + 1);
    return !message;
  };

  const send = async (request: () => Promise<unknown>): Promise<boolean> => {
    if (sending.current) return false;
    sending.current = true;
    setIsSending(true);
    setError(null);
    setDateError("");
    try {
      await request();
      return true;
    } catch (err) {
      const code = apiErrorCode(err);
      if (code === "CHARGE_CHANGED") {
        setError({ text: "Khoản thu của em vừa thay đổi. Số tiền bên dưới đã được tải lại, hãy xem lại rồi xác nhận." });
        reloadPreview();
      } else if (code === "CHARGE_ACTION_INVALID") {
        setError({ text: "Có khoản không còn dùng được cách tính đã chọn. Các khoản bên dưới đã được tải lại, hãy chọn lại rồi xác nhận." });
        reloadPreview();
      } else if (code === "LEAVE_DATE_INVALID") {
        setDateError(errorText(err, "Ngày này không dùng được. Hãy chọn ngày khác."));
      } else if (code === "STUDENT_NOT_IN_CLASS" && onGone) {
        onGone();
      } else if (code === "CHARGE_CASH_PENDING") {
        setError({ text: "Chưa đổi gì: em có khoản tiền mặt đang chờ xác nhận.", cashPending: true });
        reloadPreview();
      } else {
        setError({ text: errorText(err, "Chưa lưu được. Vui lòng thử lại.") });
      }
      return false;
    } finally {
      sending.current = false;
      setIsSending(false);
    }
  };

  return {
    reason,
    note,
    reasonMissing,
    reasonChecks,
    chosen,
    error,
    dateError,
    clearDateError: () => setDateError(""),
    /** Đã xử lý khoản tiền mặt: xem lại các khoản. Còn khoản chờ thì bản xem trước tự báo. */
    recheckCash: () => {
      setError(null);
      reloadPreview();
    },
    isSending,
    checkReason,
    send,
    setReason: (value: LeaveReason | "") => {
      setReason(value);
      setReasonMissing("");
    },
    setNote: (value: string) => {
      setNote(value);
      setReasonMissing("");
    },
    choose: (chargeId: string, action: ChargeAction) => setChosen((old) => ({ ...old, [chargeId]: action })),
    /** Gửi kèm API: ghi chú chỉ đi cùng "Lý do khác". */
    reasonInput: () => ({
      ...(reason && { reason }),
      ...(reason === "other" && { note: note.trim() }),
    }),
  };
}

export type LeaveForm = ReturnType<typeof useLeaveForm>;
