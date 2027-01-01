import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { OverviewLoading } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { goToPage } from "@/lib/paging/url-query";
import type { PagedResult } from "@/lib/paging/use-paged-list";
import { cn } from "@/lib/utils";

interface PagedListProps<T> {
  list: PagedResult<T>;
  /** Trang đang chọn trên đường dẫn. */
  page: number;
  /** Hiện khi không có mục nào. */
  empty: ReactNode;
  /** Khung bọc các dòng, vd. bảng. Mặc định là các thẻ xếp dọc. */
  container?: (rows: ReactNode) => ReactNode;
  children: (item: T) => ReactNode;
}

const stack = (rows: ReactNode) => <div className="space-y-3">{rows}</div>;

/** Khung chung của danh sách chia theo trang: đang tải, lỗi, trống, các dòng và thanh chuyển trang. */
export default function PagedList<T>({ list, page, empty, container = stack, children }: PagedListProps<T>) {
  const { data, error, loading, retry } = list;
  if (error) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-8 text-center text-sm text-red-700">
        {error}
        <Button variant="outline" className="min-h-10" onClick={retry}>
          Thử lại
        </Button>
      </div>
    );
  }
  if (!data) {
    return <OverviewLoading>Đang tải...</OverviewLoading>;
  }
  if (data.total === 0) return <div className="py-8 text-center text-gray-500">{empty}</div>;
  return (
    <div className="space-y-5">
      <div aria-busy={loading} className={cn(loading && "opacity-60")}>
        {container(data.items.map(children))}
      </div>
      <Pager page={page} limit={data.limit} total={data.total} />
    </div>
  );
}

const count = (n: number) => n.toLocaleString("vi-VN");

function Pager({ page, limit, total }: { page: number; limit: number; total: number }) {
  const last = Math.ceil(total / limit);
  if (last <= 1) return null;
  return (
    <nav
      aria-label="Chuyển trang"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-t border-gray-200 pt-4 text-sm text-gray-600"
    >
      <p role="status">
        {count((page - 1) * limit + 1)}–{count(Math.min(page * limit, total))} trong {count(total)}
      </p>
      <div className="flex items-center gap-2.5">
        <Button variant="outline" className="min-h-10" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
          <ChevronLeft className="h-4 w-4" aria-hidden />
          Trước
        </Button>
        <span>
          Trang {count(page)}/{count(last)}
        </span>
        <Button variant="outline" className="min-h-10" disabled={page >= last} onClick={() => goToPage(page + 1)}>
          Sau
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </nav>
  );
}
