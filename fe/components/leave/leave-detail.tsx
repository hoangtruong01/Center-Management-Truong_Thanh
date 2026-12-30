"use client";

import type { ReactNode } from "react";
import { Phone } from "lucide-react";
import {
  CancelLeaveButton,
  LeaveAnswer,
  LeaveImages,
  LeaveStatusTag,
  RejectLeaveDialog,
  ReviewButtons,
} from "@/components/leave/leave-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { formatPhone, telUrl } from "@/lib/approvals/requests";
import type { LeaveRequest } from "@/lib/leave/api";
import { historyText, LESSON_NOTE, lessonText, REASON_TEXT } from "@/lib/leave/text";
import { useLeaveVersion } from "@/lib/leave/updates";
import { useCancelLeave } from "@/lib/leave/use-cancel-leave";
import { useReviewLeave } from "@/lib/leave/use-review-leave";
import { useGet } from "@/lib/paging/use-get";

interface LeaveDetailDialogProps {
  id: string;
  onClose: () => void;
}

/** Một đơn. Mở từ lịch, danh sách đơn, điểm danh hoặc thông báo; server quyết định ai xem và làm được gì. */
export default function LeaveDetailDialog({ id, onClose }: LeaveDetailDialogProps) {
  const { data: leave, error, missing, retry } = useGet<LeaveRequest>(`/leave-requests/${id}`, {}, useLeaveVersion());
  const { busyId, cancel } = useCancelLeave();
  const review = useReviewLeave();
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
              <LeaveImages leave={leave} />
            </Part>
            {leave.sender?.phone && (
              <Part label="Người gửi">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="wrap-break-word min-w-0">{leave.sender.name}</p>
                  <a
                    href={telUrl(leave.sender.phone)}
                    className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-gray-300 px-3 font-semibold hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    <Phone className="h-4 w-4" aria-hidden />
                    Gọi {formatPhone(leave.sender.phone)}
                  </a>
                </div>
              </Part>
            )}
            {leave.canReview && (
              <div className="flex flex-wrap gap-2">
                <ReviewButtons leave={leave} review={review} className="flex-1" />
              </div>
            )}
            {leave.canCancel && (
              <div>
                <CancelLeaveButton busy={busyId === id} onClick={() => void cancel(id)} />
              </div>
            )}
          </div>
        )}
      </DialogContent>
      <RejectLeaveDialog review={review} />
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
