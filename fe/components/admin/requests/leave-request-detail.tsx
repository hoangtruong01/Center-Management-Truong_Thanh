"use client";

import { Fragment, type ReactNode } from "react";
import { Phone } from "lucide-react";
import RequestPill from "@/components/admin/requests/request-pill";
import {
  LeaveAnswer,
  LeaveImages,
  LeaveStatusTag,
  RejectLeaveDialog,
  ReviewButtons,
} from "@/components/leave/leave-parts";
import { closeRequest } from "@/lib/approvals/close-request";
import { formatPhone, isClosed, requestOfLeave, telUrl, timeText, type RequestItem } from "@/lib/approvals/requests";
import type { LeaveRequest } from "@/lib/leave/api";
import { LESSON_NOTE, lessonText, REASON_TEXT, reviewedText } from "@/lib/leave/text";
import { useReviewLeave } from "@/lib/leave/use-review-leave";
import { useRequestsStore } from "@/lib/stores/requests-store";

const ACTION = "min-h-10 whitespace-nowrap max-lg:flex-1";

/** Chi tiết một đơn xin nghỉ trong "Yêu cầu cần xử lý". */
export default function LeaveRequestDetail({ item, leave }: { item: RequestItem; leave: LeaveRequest }) {
  const { handleTaken } = useRequestsStore.getState();
  const review = useReviewLeave({
    onAnswered: (updated) => closeRequest(requestOfLeave(updated)),
    onTaken: (error) => void handleTaken(error, item),
  });
  const { sender, teacher } = leave;
  const facts: [string, ReactNode][] = [
    [
      leave.lessons.length > 1 ? `${leave.lessons.length} buổi xin nghỉ` : "Buổi xin nghỉ",
      leave.lessons.map(({ startTime, endTime, state }) => (
        <p key={startTime}>
          {lessonText(startTime, endTime)}
          {LESSON_NOTE[state]}
        </p>
      )),
    ],
    ["Lớp", leave.class?.name],
    ["Cơ sở", leave.branch?.name],
    ["Giáo viên", teacher?.name],
    ["Người gửi", sender && `${sender.name} (phụ huynh)`],
    ["Điện thoại", sender && (sender.phone ? formatPhone(sender.phone) : "Không có")],
    ["Ảnh kèm", leave.images.length > 0 && <LeaveImages leave={leave} />],
  ];

  return (
    <div>
      <RequestPill request={item} full />
      <h3 className="wrap-break-word mt-1.5 text-lg font-bold text-gray-900">{item.name ?? "Học sinh"}</h3>
      <p className="text-[13px] text-gray-600">{timeText(leave.createdAt)}</p>
      <p className="wrap-break-word my-3 whitespace-pre-line rounded-xl bg-gray-100 px-3.5 py-3 text-sm text-gray-900">
        <b>{REASON_TEXT[leave.reason]}.</b> {leave.note}
      </p>
      <dl className="my-3.5 grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1.5 text-sm">
        {facts.map(
          ([label, value]) =>
            value && (
              <Fragment key={label}>
                <dt className="text-gray-600">{label}</dt>
                <dd className="wrap-break-word min-w-0 text-gray-900">{value}</dd>
              </Fragment>
            ),
        )}
      </dl>
      {isClosed(item) ? (
        <div role="status" data-request-result className="mt-3 space-y-1.5 text-sm text-gray-900 outline-none">
          <LeaveStatusTag leave={leave} />
          {leave.status !== "cancelled" && <p className="text-gray-600">{reviewedText(leave)}</p>}
          <LeaveAnswer leave={leave} />
        </div>
      ) : (
        <>
          {teacher && (
            <p className="text-[13px] text-gray-600">
              Giáo viên {teacher.name} cũng duyệt được đơn này. Ai xử lý trước thì tính người đó.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {sender?.phone && (
              <a
                href={telUrl(sender.phone)}
                className={`inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-900 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${ACTION}`}
              >
                <Phone className="h-4 w-4" aria-hidden />
                Gọi {formatPhone(sender.phone)}
              </a>
            )}
            <ReviewButtons leave={leave} review={review} approveLabel="Duyệt đơn" className={ACTION} />
          </div>
        </>
      )}
      <RejectLeaveDialog review={review} />
    </div>
  );
}
