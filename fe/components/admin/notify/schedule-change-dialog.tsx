import { ChangeLine } from "@/components/admin/notify/approve-move-dialog";
import { NotifyCallout, useNotifyPreview } from "@/components/admin/notify/notify-preview";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { today } from "@/lib/admin/maintenance";
import { roomsText, scheduleText } from "@/lib/schedule/fixed-change";
import type { ClassSchedule } from "@/lib/stores/classes-store";

interface ScheduleChangeDialogProps {
  classId: string;
  className: string;
  before: ClassSchedule[];
  after: ClassSchedule[];
  onClose: () => void;
  /** `notified`: số người sẽ được báo, không tải được thì trống. */
  onConfirm: (notified?: number) => void;
}

/** "Đổi lịch cố định của lớp?" Lịch mới có hiệu lực ngay khi lưu. */
export default function ScheduleChangeDialog({
  classId,
  className,
  before,
  after,
  onClose,
  onConfirm,
}: ScheduleChangeDialogProps) {
  const count = useNotifyPreview(`/classes/${classId}/notify-preview`);
  const oldRooms = roomsText(before);
  const newRooms = roomsText(after);
  const facts = [
    ["Áp dụng từ", today()],
    ["Phòng", oldRooms && newRooms && oldRooms !== newRooms ? `${oldRooms} đổi thành ${newRooms}` : newRooms],
  ].filter(([, value]) => value);

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Đổi lịch cố định của lớp?</DialogTitle>
          <DialogDescription className="wrap-break-word text-gray-600">{className}</DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-3">
          <ChangeLine from={scheduleText(before)} to={after.length > 0 ? scheduleText(after) : "Không còn lịch cố định"} />
          {after.length === 0 && (
            <p className="text-sm text-gray-700">
              Các buổi đã tạo trong lịch vẫn giữ nguyên, muốn nghỉ thì hủy từng buổi.
            </p>
          )}
          <dl className="space-y-1.5 text-sm">
            {facts.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4">
                <dt className="shrink-0 text-gray-600">{label}</dt>
                <dd className="min-w-0 wrap-break-word text-right font-semibold text-gray-900">{value}</dd>
              </div>
            ))}
          </dl>
          <NotifyCallout after="Lưu xong" count={count} detail="nhận lịch cũ và lịch mới" />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" className="min-h-10" onClick={onClose}>
            Hủy
          </Button>
          <Button type="button" className="min-h-10" autoFocus onClick={() => onConfirm(count?.total)}>
            Lưu và báo lịch mới
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
