"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import LeaveFilters from "@/components/admin/requests/leave-filters";
import RequestPill from "@/components/admin/requests/request-pill";
import { Button } from "@/components/ui/button";
import {
  nameOf,
  REQUEST_TYPES,
  STATUS_LABEL,
  summaryOf,
  timeText,
  TYPE_LABEL,
  type RequestItem,
  type StatusFilter,
} from "@/lib/approvals/requests";
import { useRequestsStore } from "@/lib/stores/requests-store";
import { cn } from "@/lib/utils";

const SEARCH_DELAY_MS = 400;
const FIELD =
  "min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500";

export default function RequestList({ onOpen }: { onOpen: (item: RequestItem) => void }) {
  const { filter, counts, items, current, error, isLoading, isLoadingMore, hasMore, load, loadMore } =
    useRequestsStore();
  const [q, setQ] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      if (q.trim() !== useRequestsStore.getState().filter.q) void load({ q: q.trim() });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [q, load]);

  const allDone = filter.status === "pending" && !filter.q && !filter.type;
  const leavesOnly = filter.type === "leave_request";

  return (
    <>
      <div className="-mx-3.5 mb-2.5 flex gap-1.5 overflow-x-auto px-3.5 pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 lg:pb-0">
        {[null, ...REQUEST_TYPES].map((type) => {
          const active = filter.type === type;
          return (
            <button
              key={type ?? "all"}
              type="button"
              aria-pressed={active}
              onClick={() => !active && load({ type, branchId: "", classId: "" })}
              className={cn(
                "min-h-10 shrink-0 rounded-full border px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                active
                  ? "border-blue-600 bg-blue-50 font-bold text-blue-700"
                  : "border-gray-200 bg-white text-gray-900 hover:bg-gray-50",
              )}
            >
              {type ? TYPE_LABEL[type] : "Tất cả"}
              {/* Số này là số việc đang chờ, không đi cùng danh sách đã đóng. */}
              {counts && filter.status === "pending" && ` (${counts[type ?? "total"]})`}
            </button>
          );
        })}
      </div>

      <div className="mb-2.5 flex gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={100}
          aria-label="Tìm theo tên, số điện thoại, email"
          placeholder="Tên, số điện thoại, email"
          className={cn(FIELD, "min-w-0 flex-1")}
        />
        <select
          aria-label="Trạng thái"
          value={filter.status}
          onChange={(e) => load({ status: e.target.value as StatusFilter })}
          className={FIELD}
        >
          {(Object.keys(STATUS_LABEL) as StatusFilter[]).map((status) => (
            <option key={status} value={status}>
              {STATUS_LABEL[status]}
            </option>
          ))}
        </select>
      </div>

      {leavesOnly && <LeaveFilters className={cn(FIELD, "min-w-0 flex-1")} />}

      <div
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden rounded-[20px] bg-white outline-none"
        aria-busy={isLoading}
      >
        {items.map((item) => (
          <button
            key={item._id}
            type="button"
            data-request={item._id}
            aria-current={item._id === current?._id ? "true" : undefined}
            onClick={() => onOpen(item)}
            className={cn(
              "block w-full border-b border-gray-200 px-3.5 py-3 text-left hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500",
              item._id === current?._id && "lg:bg-blue-50",
            )}
          >
            <span className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 break-words font-bold text-gray-900">{nameOf(item)}</span>
              <RequestPill request={item} />
            </span>
            <span className="mt-0.5 block truncate text-sm text-gray-600">{summaryOf(item)}</span>
            <span className="mt-0.5 block text-[13px] text-gray-600">{timeText(item.createdAt)}</span>
          </button>
        ))}

        {error ? (
          <div role="alert" className="space-y-3 px-5 py-8 text-center text-sm text-red-700">
            <p>{error}</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => (items.length > 0 && hasMore ? loadMore() : load())}
            >
              Thử lại
            </Button>
          </div>
        ) : isLoading || isLoadingMore ? (
          <p className="flex items-center justify-center gap-2 px-5 py-8 text-sm text-gray-600">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Đang tải...
          </p>
        ) : items.length === 0 ? (
          <div className="px-5 py-11 text-center text-sm text-gray-600">
            <p className="font-bold">
              {allDone ? "Đã xử lý hết yêu cầu" : "Không có yêu cầu phù hợp"}
            </p>
            <p>{allDone ? "Yêu cầu mới sẽ hiện ở đây." : "Thử đổi bộ lọc hoặc từ khoá."}</p>
          </div>
        ) : hasMore ? (
          <div className="p-3 text-center">
            <Button type="button" variant="outline" onClick={() => loadMore()}>
              Xem thêm
            </Button>
          </div>
        ) : null}
      </div>
    </>
  );
}
