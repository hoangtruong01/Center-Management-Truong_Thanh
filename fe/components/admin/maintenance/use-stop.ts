import { useState } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { stopMaintenance } from "@/lib/admin/maintenance";
import { errorText } from "@/lib/approvals/requests";
import { notify } from "@/lib/notify";

/** "Tắt bảo trì" ở màn Bảo trì và ở dải nhắc: cùng một câu hỏi. */
export function useStop() {
  const confirm = useConfirm();
  const [isStopping, setIsStopping] = useState(false);

  const stop = async () => {
    if (isStopping) return;
    const agreed = await confirm({
      title: "Tắt bảo trì?",
      description: "Mọi người dùng lại được web và app ngay.",
      confirmLabel: "Tắt bảo trì",
    });
    if (!agreed) return;
    setIsStopping(true);
    try {
      await stopMaintenance();
      notify.success("Đã tắt bảo trì");
    } catch (error) {
      notify.error(errorText(error, "Chưa tắt được bảo trì. Vui lòng thử lại."));
    } finally {
      setIsStopping(false);
    }
  };

  return { stop, isStopping };
}
