"use client";

import type { ReactNode } from "react";
import LeavePages from "@/components/leave/leave-pages";
import { CancelLeaveButton, LeaveAnswer, LeaveStatusTag } from "@/components/leave/leave-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { LeaveRequest } from "@/lib/leave/api";
import { openLeave } from "@/lib/leave/open-leave";
import { historyText, lessonText, REASON_TEXT } from "@/lib/leave/text";
import { useCancelLeave } from "@/lib/leave/use-cancel-leave";

interface LeaveListDialogProps {
  /** Không có khi không còn con nào đang học. */
  onNew?: () => void;
  onClose: () => void;
}

/** Mọi đơn phụ huynh đã gửi, của tất cả các con, mới nhất trước. */
export default function LeaveListDialog({ onNew, onClose }: LeaveListDialogProps) {
  const { busyId, cancel } = useCancelLeave();

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pr-8 text-left">
          <DialogTitle>Đơn xin nghỉ</DialogTitle>
          {onNew && (
            <Button type="button" className="min-h-10" onClick={onNew}>
              Xin nghỉ
            </Button>
          )}
        </DialogHeader>
        <LeavePages empty="Bạn chưa gửi đơn xin nghỉ nào.">
          {(leave) => (
            <LeaveRow key={leave._id} leave={leave}>
              {leave.canCancel && (
                <CancelLeaveButton busy={busyId === leave._id} onClick={() => void cancel(leave._id)} />
              )}
            </LeaveRow>
          )}
        </LeavePages>
      </DialogContent>
    </Dialog>
  );
}

/** `children`: nút cạnh "Xem đơn". */
export function LeaveRow({ leave, children }: { leave: LeaveRequest; children?: ReactNode }) {
  const title = [leave.student?.name, leave.class?.name].filter(Boolean).join(" · ");
  return (
    <li className="space-y-2 rounded-xl border border-gray-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="wrap-break-word min-w-0 font-bold text-gray-900">{title}</h3>
        <LeaveStatusTag leave={leave} />
      </div>
      <ul className="text-sm text-gray-900">
        {leave.lessons.map(({ startTime }) => (
          <li key={startTime}>{lessonText(startTime)}</li>
        ))}
      </ul>
      <p className="text-sm text-gray-600">
        {REASON_TEXT[leave.reason]}. {historyText(leave)}
      </p>
      <LeaveAnswer leave={leave} />
      <div className="flex flex-wrap gap-2 pt-1">
        <Button
          type="button"
          variant="outline"
          className="min-h-10"
          aria-label={`Xem đơn ${title}, ${lessonText(leave.lessons[0].startTime)}`}
          onClick={() => openLeave(leave._id)}
        >
          Xem đơn
        </Button>
        {children}
      </div>
    </li>
  );
}
