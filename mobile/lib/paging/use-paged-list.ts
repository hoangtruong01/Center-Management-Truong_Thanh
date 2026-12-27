import { useEffect, useState } from "react";
import { createPagedList, emptyList, GetPage, ListParams, PagedState } from "@/lib/paging/page-list";

/**
 * A list loaded page by page. `parts`: the query, or several shown one after
 * the other; null = not used. `get` must not change between renders.
 */
export function usePagedList<T extends { _id: string }>(
  get: GetPage,
  parts: ListParams[] | null,
  errorText: string,
) {
  const [state, setState] = useState<PagedState<T>>(emptyList);
  const [list] = useState(() => createPagedList<T>(get, errorText, setState));
  const query = parts && JSON.stringify(parts);

  useEffect(() => {
    if (!query) return;
    void list.show(JSON.parse(query));
    return list.stop;
  }, [query, list]);

  return { ...state, reload: list.reload, loadMore: list.loadMore, retry: list.retry };
}

/** The value once it has not changed for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
