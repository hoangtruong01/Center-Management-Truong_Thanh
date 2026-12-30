"use client";

import { useId, useRef, useState } from "react";
import LeaveDetailDialog from "@/components/leave/leave-detail";
import { LeaveRow } from "@/components/leave/leave-list";
import LeavePages from "@/components/leave/leave-pages";
import { LeaveImages, RejectLeaveDialog, ReviewButtons } from "@/components/leave/leave-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { timeText } from "@/lib/approvals/requests";
import type { LeaveRequest } from "@/lib/leave/api";
import { closeLeave, useOpenedLeave } from "@/lib/leave/open-leave";
import { lessonsText, REASON_TEXT } from "@/lib/leave/text";
import { useLeaveNotices, useLeaveVersion } from "@/lib/leave/updates";
import { useReviewLeave } from "@/lib/leave/use-review-leave";
import { useGet } from "@/lib/paging/use-get";
import { removeRow } from "@/lib/remove-row";
import { cn } from "@/lib/utils";

/** Đơn đang mở của giáo viên, từ thông báo, danh sách hoặc điểm danh. Đặt một lần ở khung của vai trò. */
export function TeacherLeaveDetail() {
  const id = useOpenedLeave();
  useLeaveNotices();
  return id && <LeaveDetailDialog key={id} id={id} onClose={closeLeave} />;
}

/** Nút ở đầu Lịch dạy, kèm số đơn đang chờ của các lớp mình dạy. */
export function TeacherLeavesButton() {
  const [open, setOpen] = useState(false);
  const { data } = useGet<{ count: number }>("/leave-requests/pending-count", {}, useLeaveVersion());
  const count = data?.count ?? 0;
  return (
    <>
      <Button variant="outline" size="sm" className="min-h-10 text-sm" onClick={() => setOpen(true)}>
        Đơn xin nghỉ{count > 0 && ` (${count})`}
      </Button>
      {open && <TeacherLeavesDialog count={data?.count} onClose={() => setOpen(false)} />}
    </>
  );
}

const TABS = [
  { status: "pending", label: "Chờ duyệt", empty: "Không có đơn nào chờ duyệt." },
  { status: "closed", label: "Đã xử lý", empty: "Chưa có đơn nào đã xử lý." },
] as const;

function TeacherLeavesDialog({ count, onClose }: { count: number | undefined; onClose: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>(TABS[0]);
  const panel = useRef<HTMLDivElement>(null);
  /** Đơn vừa trả lời: ẩn ngay, không chờ danh sách tải lại. */
  const [answered, setAnswered] = useState<string[]>([]);
  const review = useReviewLeave({
    onAnswered: ({ _id }) =>
      removeRow(
        panel.current?.querySelector<HTMLElement>(`[data-leave="${_id}"]`),
        () => setAnswered((ids) => [...ids, _id]),
        { rest: () => panel.current },
      ),
  });
  const panelId = useId();

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Đơn xin nghỉ</DialogTitle>
        </DialogHeader>
        <div role="group" aria-label="Lọc đơn" className="mt-3 flex flex-wrap gap-1 rounded-lg bg-gray-100 p-1">
          {TABS.map((item) => (
            <button
              key={item.status}
              type="button"
              aria-pressed={item === tab}
              aria-controls={panelId}
              onClick={() => setTab(item)}
              className={cn(
                "min-h-10 flex-1 rounded-md px-3 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                item === tab ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900",
              )}
            >
              {item.label}
              {item.status === "pending" && count !== undefined && ` (${count})`}
            </button>
          ))}
        </div>
        <div id={panelId} ref={panel} className="overflow-x-clip outline-none [overflow-clip-margin:4px]">
          <LeavePages key={tab.status} query={{ status: tab.status }} empty={tab.empty}>
            {(leave) =>
              leave.status === "pending" ? (
                !answered.includes(leave._id) && <PendingRow key={leave._id} leave={leave} review={review} />
              ) : (
                <LeaveRow key={leave._id} leave={leave} />
              )
            }
          </LeavePages>
        </div>
      </DialogContent>
      <RejectLeaveDialog review={review} />
    </Dialog>
  );
}

function PendingRow({ leave, review }: { leave: LeaveRequest; review: ReturnType<typeof useReviewLeave> }) {
  return (
    <li
      data-leave={leave._id}
      className="space-y-1.5 rounded-xl border border-gray-200 p-4 text-sm text-gray-900 outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      <h3 className="wrap-break-word text-base font-bold">{leave.student?.name ?? "Học sinh"}</h3>
      {leave.class && <p className="wrap-break-word text-gray-600">{leave.class.name}</p>}
      <p>{lessonsText(leave.lessons)}</p>
      <p className="wrap-break-word whitespace-pre-line">
        <b>{REASON_TEXT[leave.reason]}.</b> {leave.note}
      </p>
      <p className="text-gray-600">Phụ huynh gửi {timeText(leave.createdAt)}</p>
      <LeaveImages leave={leave} />
      {leave.canReview && (
        <div className="flex flex-wrap gap-2 pt-1.5">
          <ReviewButtons leave={leave} review={review} className="flex-1" />
        </div>
      )}
    </li>
  );
}
