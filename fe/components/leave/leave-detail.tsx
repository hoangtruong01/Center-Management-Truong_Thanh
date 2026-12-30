"use client";

import type { ReactNode } from "react";
import { CancelLeaveButton, LeaveAnswer, LeaveStatusTag } from "@/components/leave/leave-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import type { LeaveRequest } from "@/lib/leave/api";
import { historyText, lessonText, REASON_TEXT } from "@/lib/leave/text";
import { useCancelLeave } from "@/lib/leave/use-cancel-leave";
import { notify } from "@/lib/notify";
import { useGet } from "@/lib/paging/use-get";
import { openPrivateFile } from "@/lib/services/submission-files";

const LESSON_NOTE = { active: "", cancelled: " (lớp nghỉ buổi này)", moved: " (đã dời sang ngày khác)" };

interface LeaveDetailDialogProps {
  id: string;
  version: number;
  onChanged: () => void;
  onClose: () => void;
}

/** Một đơn. Mở từ Lịch học, danh sách đơn hoặc thông báo; server quyết định ai xem được gì. */
export default function LeaveDetailDialog({ id, version, onChanged, onClose }: LeaveDetailDialogProps) {
  const { data: leave, error, missing, retry } = useGet<LeaveRequest>(`/leave-requests/${id}`, {}, version);
  const { busyId, cancel } = useCancelLeave(onChanged);
  const who = [leave?.student?.name, leave?.class?.name].filter(Boolean).join(" · ");

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Đơn xin nghỉ</DialogTitle>
          {who && !error && <p className="wrap-break-word text-sm text-gray-600">{who}</p>}
        </DialogHeader>
        {error ? (
          <div role="alert" className="space-y-3 py-8 text-center text-sm text-red-700">
            <p>{missing ? "Đơn không còn, hoặc bạn không xem được đơn này." : error}</p>
            {!missing && (
              <Button type="button" variant="outline" className="min-h-10" onClick={retry}>
                Thử lại
              </Button>
            )}
          </div>
        ) : !leave ? (
          <SkeletonRegion label="Đang tải đơn xin nghỉ..." className="mt-4 space-y-3">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-16 rounded-xl" />
          </SkeletonRegion>
        ) : (
          <div className="mt-4 divide-y divide-gray-200 text-sm text-gray-900 [&>*]:py-3.5 [&>:first-child]:pt-0">
            <Part label="Trạng thái" aside={<LeaveStatusTag leave={leave} />}>
              <p className="text-gray-600">{historyText(leave)}</p>
              <LeaveAnswer leave={leave} />
            </Part>
            <Part label={leave.lessons.length > 1 ? `${leave.lessons.length} buổi xin nghỉ` : "Buổi xin nghỉ"}>
              {leave.lessons.map(({ startTime, endTime, state }) => (
                <p key={startTime}>
                  {lessonText(startTime, endTime)}
                  {LESSON_NOTE[state]}
                </p>
              ))}
              {leave.teacher && <p className="text-gray-600">Giáo viên: {leave.teacher.name}</p>}
            </Part>
            <Part label="Lý do">
              <p>{REASON_TEXT[leave.reason]}</p>
              {leave.note && <p className="wrap-break-word whitespace-pre-line">{leave.note}</p>}
              {leave.images.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {leave.images.map((image, i) => (
                    <Button
                      key={image._id}
                      type="button"
                      variant="outline"
                      className="min-h-10"
                      onClick={() =>
                        openPrivateFile(`/leave-requests/images/${image._id}`, "anh-kem").catch(
                          (err: Error) => notify.error(err.message),
                        )
                      }
                    >
                      Xem ảnh {i + 1}
                    </Button>
                  ))}
                </div>
              )}
            </Part>
            {leave.canCancel && (
              <div>
                <CancelLeaveButton busy={busyId === id} onClick={() => void cancel(id)} />
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Part({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-bold">{label}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}
