import { replacePage } from "@/lib/paging/url-query";
import { useGet, type Query } from "@/lib/paging/use-get";

/** Danh sách BE chia theo số trang (CLS-08): GET …?page=2&q=… trả về đúng dạng này. */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

type PageQuery = { page: number; limit?: number } & Query;

export type PagedResult<T> = ReturnType<typeof usePagedList<T>>;

/** Trang này không còn (vừa bỏ mục cuối cùng, đường dẫn cũ): về trang cuối. */
function pageExists({ page, items, total, limit }: Page<unknown>): boolean {
  if (page === 1 || items.length > 0) return true;
  replacePage(Math.ceil(total / limit));
  return false;
}

/** Một trang của danh sách, theo bộ lọc và số trang trên đường dẫn. */
export const usePagedList = <T>(path: string, query: PageQuery, version = 0) =>
  useGet<Page<T>>(path, query, version, pageExists);
