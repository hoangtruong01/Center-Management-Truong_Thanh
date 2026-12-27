"use client";

import { X } from "lucide-react";
import { useParentDashboardStore } from "@/lib/stores/parent-dashboard-store";

/** Trung tâm bỏ liên kết con trong lúc phụ huynh đang mở trang. Câu chữ giống app. */
export default function UnlinkedNotice() {
  const unlinkedName = useParentDashboardStore((s) => s.unlinkedName);
  const next = useParentDashboardStore((s) => s.data?.child?.name);
  if (!unlinkedName) return null;

  return (
    <div
      role="status"
      className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 py-1 pl-4 pr-1 text-sm text-amber-900"
    >
      <p className="flex-1 py-2">
        Tài khoản của bạn không còn liên kết với <strong>{unlinkedName}</strong>.
        {next && ` Trang đang hiển thị thông tin của ${next}.`} Nếu chưa đúng, vui lòng liên hệ trung
        tâm.
      </p>
      <button
        type="button"
        aria-label="Đóng thông báo"
        onClick={() => useParentDashboardStore.setState({ unlinkedName: null })}
        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
