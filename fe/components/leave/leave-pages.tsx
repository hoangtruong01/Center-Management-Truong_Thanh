import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import type { LeaveRequest } from "@/lib/leave/api";
import { useLeaveVersion } from "@/lib/leave/updates";
import { useGet, type Query } from "@/lib/paging/use-get";
import type { Page } from "@/lib/paging/use-paged-list";

const NO_FILTER: Query = {};

interface LeavePagesProps {
  query?: Query;
  /** Câu hiện khi không có đơn nào. */
  empty: string;
  children: (leave: LeaveRequest) => ReactNode;
}

/** Danh sách đơn chia trang, mới nhất trước. */
export default function LeavePages({ query = NO_FILTER, empty, children }: LeavePagesProps) {
  const [page, setPage] = useState(1);
  const { data, error, loading, retry } = useGet<Page<LeaveRequest>>(
    "/leave-requests",
    { ...query, page },
    useLeaveVersion(),
  );
  const last = data ? Math.max(1, Math.ceil(data.total / data.limit)) : page;
  // Vừa xử lý đơn cuối cùng của trang cuối
  if (page > last) setPage(last);

  if (error) {
    return (
      <div role="alert" className="space-y-3 py-8 text-center text-sm text-red-700">
        <p>{error}</p>
        <Button type="button" variant="outline" className="min-h-10" onClick={retry}>
          Thử lại
        </Button>
      </div>
    );
  }
  if (!data) {
    return (
      <SkeletonRegion label="Đang tải đơn xin nghỉ..." className="mt-4 space-y-3">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </SkeletonRegion>
    );
  }
  if (data.total === 0) return <p className="py-10 text-center text-gray-600">{empty}</p>;
  return (
    <>
      <ul aria-busy={loading} className="mt-4 space-y-3">
        {data.items.map(children)}
      </ul>
      {last > 1 && (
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
    </>
  );
}
