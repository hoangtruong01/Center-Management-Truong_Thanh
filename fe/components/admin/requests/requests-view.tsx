"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import LeaveRequestDetail from "@/components/admin/requests/leave-request-detail";
import RequestDetail from "@/components/admin/requests/request-detail";
import RequestList from "@/components/admin/requests/request-list";
import { errorText, fetchLeaveRequest, type RequestItem } from "@/lib/approvals/requests";
import { closeLeave, useOpenedLeave } from "@/lib/leave/open-leave";
import { useRequestsStore } from "@/lib/stores/requests-store";
import { cn } from "@/lib/utils";

const BACK =
  "grid h-10 w-10 shrink-0 place-items-center rounded-lg text-gray-900 hover:bg-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

/**
 * Yêu cầu cần xử lý (ACC-02). Máy tính: danh sách và chi tiết cạnh nhau. Màn hẹp: danh sách
 * trước, bấm mới mở chi tiết; nút lùi của trình duyệt đưa về danh sách.
 */
export default function RequestsView() {
  const { current, notice, start, open, tell } = useRequestsStore();
  const askedLeave = useOpenedLeave();
  const [detailOpen, setDetailOpen] = useState(false);
  /** Mật khẩu tạm đã cấp, theo yêu cầu. Chỉ ở đây, rời màn là mất. */
  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const rootRef = useRef<HTMLDivElement>(null);
  /** Dòng vừa mở trên màn hẹp và thứ tự của nó. */
  const openedId = useRef<{ id: string; at: number } | null>(null);

  useEffect(() => {
    void start();
  }, [start]);

  useEffect(() => {
    const close = () => setDetailOpen(false);
    window.addEventListener("popstate", close);
    return () => window.removeEventListener("popstate", close);
  }, []);

  // Màn hẹp: mở chi tiết thì về đầu màn, đóng thì trở lại đúng dòng vừa mở.
  useEffect(() => {
    if (detailOpen) {
      rootRef.current?.scrollIntoView();
    } else if (openedId.current) {
      const { id, at } = openedId.current;
      const rows = [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-request]") ?? [])];
      // Vừa xử lý xong thì dòng đó đã đi: đứng ở dòng thế chỗ.
      (rows.find((row) => row.dataset.request === id) ?? rows[Math.min(at, rows.length - 1)])?.focus();
      openedId.current = null;
    }
  }, [detailOpen]);

  // Người khác đã xử lý và không đọc lại được yêu cầu: không còn gì để xem.
  useEffect(() => {
    if (detailOpen && !current) window.history.back();
  }, [detailOpen, current]);

  const openItem = (item: RequestItem) => {
    open(item);
    if (window.matchMedia("(min-width: 1024px)").matches) return;
    const at = useRequestsStore.getState().items.findIndex((r) => r._id === item._id);
    openedId.current = { id: item._id, at: Math.max(0, at) };
    window.history.pushState(null, "");
    setDetailOpen(true);
  };

  // Bấm thông báo có đơn mới: mở đúng đơn đó, dù đơn không nằm trong trang đang tải.
  const openAsked = useEffectEvent((item: RequestItem) => {
    closeLeave();
    openItem(item);
  });
  const askedMissing = useEffectEvent((error: unknown) => {
    closeLeave();
    const status = (error as { response?: { status?: number } }).response?.status;
    tell(status === 404 ? "Đơn xin nghỉ này không còn." : errorText(error, "Chưa mở được đơn xin nghỉ."));
  });
  useEffect(() => {
    if (!askedLeave) return;
    let ignore = false;
    fetchLeaveRequest(askedLeave).then(
      (item) => {
        if (!ignore) openAsked(item);
      },
      (error: unknown) => {
        if (!ignore) askedMissing(error);
      },
    );
    return () => {
      ignore = true;
    };
  }, [askedLeave]);

  const noticeBox = notice && (
    <p role="status" className="mb-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
      {notice}
    </p>
  );

  return (
    // Máy tính: vừa một màn hình dưới thanh tiêu đề, hai cột tự cuộn bên trong.
    <div ref={rootRef} className="flex flex-col lg:h-[calc(100dvh-6.75rem)] lg:min-h-[480px]">
      {detailOpen && (
        <div className="mb-3 flex min-h-10 items-center gap-2 lg:hidden">
          <button
            type="button"
            onClick={() => window.history.back()}
            aria-label="Quay lại danh sách"
            className={BACK}
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
          <h2 className="text-base font-bold text-gray-900">Chi tiết yêu cầu</h2>
        </div>
      )}

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(300px,5fr)_6fr]">
        <section
          aria-label="Danh sách yêu cầu"
          className={cn("flex min-h-0 min-w-0 flex-col", detailOpen && "max-lg:hidden")}
        >
          {/* Màn hẹp: chi tiết đang ẩn thì câu báo ở đây. */}
          <div className={cn(current && "lg:hidden")}>{noticeBox}</div>
          <RequestList onOpen={openItem} />
        </section>
        <section
          aria-label="Chi tiết yêu cầu"
          className={cn(
            "min-h-0 min-w-0 overflow-y-auto rounded-[20px] bg-white px-5 py-4",
            !detailOpen && "max-lg:hidden",
          )}
        >
          {current ? (
            <>
              {noticeBox}
              {current.leave ? (
                <LeaveRequestDetail key={current._id} item={current} leave={current.leave} />
              ) : (
                <RequestDetail
                  key={current._id}
                  item={current}
                  password={passwords[current._id]}
                  onPassword={(id, password) => setPasswords((all) => ({ ...all, [id]: password }))}
                />
              )}
            </>
          ) : (
            <p className="px-5 py-11 text-center text-sm text-gray-600">
              Chọn một yêu cầu để xem chi tiết.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
