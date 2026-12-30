"use client";

import { useState } from "react";
import { CancelLeaveButton, LeaveAnswer, LeaveStatusTag } from "@/components/leave/leave-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import type { LeaveRequest } from "@/lib/leave/api";
import { openLeave } from "@/lib/leave/open-leave";
import { historyText, lessonText, REASON_TEXT } from "@/lib/leave/text";
import { useCancelLeave } from "@/lib/leave/use-cancel-leave";
import { useGet } from "@/lib/paging/use-get";
import type { Page } from "@/lib/paging/use-paged-list";

interface LeaveListDialogProps {
  version: number;
  /** Không có khi không còn con nào đang học. */
  onNew?: () => void;
  onChanged: () => void;
  onClose: () => void;
}

/** Mọi đơn phụ huynh đã gửi, của tất cả các con, mới nhất trước. */
export default function LeaveListDialog({ version, onNew, onChanged, onClose }: LeaveListDialogProps) {
  const [page, setPage] = useState(1);
  const { data, error, loading, retry } = useGet<Page<LeaveRequest>>("/leave-requests", { page }, version);
  const { busyId, cancel } = useCancelLeave(onChanged);
  const last = data ? Math.ceil(data.total / data.limit) : 1;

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
        {error ? (
          <div role="alert" className="space-y-3 py-8 text-center text-sm text-red-700">
            <p>{error}</p>
            <Button type="button" variant="outline" className="min-h-10" onClick={retry}>
              Thử lại
            </Button>
          </div>
        ) : !data ? (
          <SkeletonRegion label="Đang tải đơn xin nghỉ..." className="mt-4 space-y-3">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </SkeletonRegion>
        ) : data.total === 0 ? (
          <p className="py-10 text-center text-gray-600">Bạn chưa gửi đơn xin nghỉ nào.</p>
        ) : (
          <ul aria-busy={loading} className="mt-4 space-y-3">
            {data.items.map((leave) => (
              <LeaveRow
                key={leave._id}
                leave={leave}
                busy={busyId === leave._id}
                onCancel={() => void cancel(leave._id)}
              />
            ))}
          </ul>
        )}
        {last > 1 && !error && (
          <div className="mt-4 flex items-center justify-between gap-3 text-sm text-gray-600">
            <Button type="button" variant="outline" className="min-h-10" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Trước
            </Button>
            <span role="status">
              Trang {page}/{last}
            </span>
            <Button type="button" variant="outline" className="min-h-10" disabled={page >= last} onClick={() => setPage(page + 1)}>
              Sau
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function LeaveRow({ leave, busy, onCancel }: { leave: LeaveRequest; busy: boolean; onCancel: () => void }) {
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
        {leave.canCancel && <CancelLeaveButton busy={busy} onClick={onCancel} />}
      </div>
    </li>
  );
}
