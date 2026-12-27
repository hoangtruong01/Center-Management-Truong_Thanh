"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import RequestDetail from "@/components/admin/requests/request-detail";
import RequestList from "@/components/admin/requests/request-list";
import type { RequestItem } from "@/lib/approvals/requests";
import { useRequestsStore } from "@/lib/stores/requests-store";
import { cn } from "@/lib/utils";

interface RequestsViewProps {
  /** Có khi là trang riêng: nút quay về trang quản trị. */
  homeHref?: string;
  /** Chiều cao trên máy tính, hai cột tự cuộn bên trong. */
  className?: string;
}

const BACK =
  "grid h-10 w-10 shrink-0 place-items-center rounded-lg text-gray-900 hover:bg-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

/**
 * Yêu cầu cần xử lý (ACC-02). Máy tính: danh sách và chi tiết cạnh nhau. Màn hẹp: danh sách
 * trước, bấm mới mở chi tiết; nút lùi của trình duyệt đưa về danh sách.
 */
export default function RequestsView({ homeHref, className }: RequestsViewProps) {
  const { current, notice, start, open } = useRequestsStore();
  const [detailOpen, setDetailOpen] = useState(false);
  /** Mật khẩu tạm đã cấp, theo yêu cầu. Chỉ ở đây, rời màn là mất. */
  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const openedId = useRef<string | null>(null);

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
      rootRef.current
        ?.querySelector<HTMLElement>(`[data-request="${openedId.current}"]`)
        ?.focus();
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
    openedId.current = item._id;
    window.history.pushState(null, "");
    setDetailOpen(true);
  };

  const noticeBox = notice && (
    <p role="status" className="mb-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
      {notice}
    </p>
  );

  return (
    <div ref={rootRef} className={cn("flex scroll-mt-28 flex-col", className)}>
      <div className="mb-3 flex min-h-10 items-center gap-2">
        {detailOpen && (
          <button
            type="button"
            onClick={() => window.history.back()}
            aria-label="Quay lại danh sách"
            className={cn(BACK, "lg:hidden")}
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
        )}
        {homeHref && (
          <Link
            href={homeHref}
            aria-label="Về trang quản trị"
            className={cn(BACK, detailOpen && "max-lg:hidden")}
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </Link>
        )}
        <h2 className="text-lg font-bold text-gray-900">
          <span className={cn(detailOpen && "max-lg:hidden")}>Yêu cầu cần xử lý</span>
          {detailOpen && <span className="lg:hidden">Chi tiết yêu cầu</span>}
        </h2>
      </div>

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(300px,5fr)_6fr]">
        <section
          aria-label="Danh sách yêu cầu"
          className={cn("flex min-h-0 min-w-0 flex-col", detailOpen && "max-lg:hidden")}
        >
          {!current && noticeBox}
          <RequestList onOpen={openItem} />
        </section>
        <section
          aria-label="Chi tiết yêu cầu"
          className={cn(
            "min-h-0 min-w-0 overflow-y-auto rounded-xl border border-gray-200 bg-white px-5 py-4",
            !detailOpen && "max-lg:hidden",
          )}
        >
          {current ? (
            <>
              {noticeBox}
              <RequestDetail
                key={current._id}
                item={current}
                password={passwords[current._id]}
                onPassword={(id, password) => setPasswords((all) => ({ ...all, [id]: password }))}
              />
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
