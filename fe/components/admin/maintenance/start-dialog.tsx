import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import Callout from "@/components/admin/notify/callout";
import { FormError, useFormError } from "@/components/admin/scholarships/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { momentOf, startMaintenance, type MaintenanceContent } from "@/lib/admin/maintenance";
import { errorText } from "@/lib/approvals/requests";
import { notify } from "@/lib/notify";

export default function StartDialog({ content, onClose }: { content: MaintenanceContent; onClose: () => void }) {
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useFormError();

  const start = async () => {
    if (isStarting) return;
    setIsStarting(true);
    setError("");
    try {
      await startMaintenance(content);
      notify.success("Đã bật bảo trì");
      onClose();
    } catch (err) {
      setError(errorText(err, "Chưa bật được bảo trì. Vui lòng thử lại."));
      setIsStarting(false);
    }
  };

  return (
    <Dialog open onOpenChange={() => !isStarting && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Bật bảo trì toàn hệ thống?</DialogTitle>
          <DialogDescription className="text-gray-700">
            Giáo viên, học sinh và phụ huynh sẽ không dùng được web và app cho tới khi bạn tắt.
          </DialogDescription>
        </DialogHeader>
        <Callout tone="amber" icon={TriangleAlert} title="Bài đang làm dở có thể không lưu được" className="mt-4">
          Nên bật sau 22:00, khi không còn ca học và không ai đang làm bài.
        </Callout>
        <dl className="mt-4 flex flex-wrap justify-between gap-x-4 text-sm">
          <dt className="text-gray-600">Dự kiến xong</dt>
          <dd className="font-bold text-gray-900">
            {content.expectedEndAt ? momentOf(content.expectedEndAt) : "Chưa đặt giờ"}
          </dd>
        </dl>
        <FormError error={error} className="mt-4" />
        <DialogFooter>
          <Button type="button" variant="outline" className="min-h-10" autoFocus onClick={onClose} disabled={isStarting}>
            Hủy
          </Button>
          <Button type="button" variant="destructive" className="min-h-10" aria-disabled={isStarting} onClick={start}>
            {isStarting ? "Đang bật..." : "Bật bảo trì"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
