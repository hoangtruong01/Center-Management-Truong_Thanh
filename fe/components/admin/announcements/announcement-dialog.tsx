import { useState } from "react";
import { TriangleAlert, Undo2 } from "lucide-react";
import Callout from "@/components/admin/notify/callout";
import { FormError, useFormError } from "@/components/admin/scholarships/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { recallAnnouncement, recipientsText, type Announcement } from "@/lib/admin/announcements";
import { momentOf } from "@/lib/admin/maintenance";
import { errorText } from "@/lib/approvals/requests";
import { notify } from "@/lib/notify";

interface AnnouncementDialogProps {
  item: Announcement;
  onRecalled: (at: string) => void;
  onClose: () => void;
}

export default function AnnouncementDialog({ item, onRecalled, onClose }: AnnouncementDialogProps) {
  const [isAsking, setIsAsking] = useState(false);
  const [isRecalling, setIsRecalling] = useState(false);
  const [error, setError] = useFormError();

  const recall = async () => {
    if (isRecalling) return;
    setIsRecalling(true);
    setError("");
    try {
      const { data } = await recallAnnouncement(item.id);
      onRecalled(data?.recalledAt ?? new Date().toISOString());
      setIsAsking(false);
      notify.success("Đã thu hồi thông báo");
    } catch (err) {
      setError(errorText(err, "Chưa thu hồi được thông báo. Vui lòng thử lại."));
    } finally {
      setIsRecalling(false);
    }
  };

  const facts = [
    ["Người nhận", recipientsText(item)],
    ["Gửi lúc", momentOf(item.sentAt)],
    ["Người gửi", item.sentBy?.name],
    ["Đã đọc", `${item.readCount}/${item.recipientCount}`],
  ].filter(([, value]) => value);

  return (
    <Dialog open onOpenChange={() => !isRecalling && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Chi tiết thông báo</DialogTitle>
        </DialogHeader>
        <h3 className="mt-4 wrap-break-word text-base font-bold text-gray-900">{item.title}</h3>
        <p className="mt-1.5 whitespace-pre-line wrap-break-word text-sm text-gray-800">{item.body}</p>
        <dl className="mt-4 space-y-1.5 border-t border-gray-200 pt-3 text-sm">
          {facts.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt className="shrink-0 text-gray-600">{label}</dt>
              <dd className="min-w-0 wrap-break-word text-right font-semibold text-gray-900">{value}</dd>
            </div>
          ))}
        </dl>

        {item.recalledAt ? (
          <Callout tone="gray" icon={Undo2} title="Đã thu hồi" className="mt-4">
            Người nhận không còn thấy thông báo này.
          </Callout>
        ) : (
          isAsking && (
            <Callout tone="amber" icon={TriangleAlert} title="Thu hồi thông báo này?" className="mt-4">
              Thông báo biến mất khỏi danh sách của mọi người. Ai đã đọc thì vẫn biết nội dung.
            </Callout>
          )
        )}
        <FormError error={error} className="mt-4" />

        <DialogFooter>
          {isAsking ? (
            <>
              <Button
                type="button"
                variant="outline"
                className="min-h-10"
                autoFocus
                disabled={isRecalling}
                onClick={() => {
                  setIsAsking(false);
                  setError("");
                }}
              >
                Không
              </Button>
              <Button type="button" variant="destructive" className="min-h-10" aria-disabled={isRecalling} onClick={recall}>
                {isRecalling ? "Đang thu hồi..." : "Thu hồi"}
              </Button>
            </>
          ) : (
            <>
              {!item.recalledAt && (
                <Button type="button" variant="outline" className="min-h-10" onClick={() => setIsAsking(true)}>
                  <Icon icon={Undo2} flat />
                  Thu hồi
                </Button>
              )}
              <Button type="button" className="min-h-10" autoFocus onClick={onClose}>
                Đóng
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
