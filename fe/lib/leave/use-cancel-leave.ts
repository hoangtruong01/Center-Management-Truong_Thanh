import { useState } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { errorText } from "@/lib/approvals/requests";
import { cancelLeave } from "@/lib/leave/api";
import { leaveChanged } from "@/lib/leave/updates";
import { notify } from "@/lib/notify";

/** Hỏi lại rồi hủy đơn. Không hủy được cũng tải lại: có thể đơn vừa được trả lời. */
export function useCancelLeave() {
  const confirm = useConfirm();
  const [busyId, setBusyId] = useState<string | null>(null);

  const cancel = async (id: string) => {
    const agreed = await confirm({
      title: "Hủy đơn xin nghỉ?",
      description: "Giáo viên sẽ không xét đơn này nữa.",
      confirmLabel: "Hủy đơn",
      cancelLabel: "Giữ đơn",
      danger: true,
    });
    if (!agreed) return;
    setBusyId(id);
    try {
      await cancelLeave(id);
      notify.success("Đã hủy đơn xin nghỉ");
    } catch (error) {
      notify.error(errorText(error, "Chưa hủy được đơn. Vui lòng thử lại."));
    } finally {
      setBusyId(null);
      leaveChanged();
    }
  };

  return { busyId, cancel };
}
