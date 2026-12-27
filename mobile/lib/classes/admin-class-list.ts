import { useCallback, useEffect, useRef, useState } from "react";
import api from "@/lib/api";
import { Class, normalizeClass } from "@/lib/stores/classes-store";
import { ListParams, SEARCH_WAIT_MS, searchParam, totalOf } from "@/lib/paging/page-list";
import { useDebounced, usePagedList } from "@/lib/paging/use-paged-list";

/**
 * Class list of an admin, 50 at a time (GET /classes?page=…). Teachers,
 * students and parents have few classes and keep the full list of the store.
 */
export type ClassFilter = "all" | "active" | "inactive";

const LIST_FAILED = "Không thể tải danh sách lớp học";
/** Newest first: a class just created is on the first page. */
const SORT = { sort: "-createdAt" };

/**
 * "Đã kết thúc" is every class that is not active, but the server takes one
 * status per request: the ended classes come first, then the paused ones.
 */
const CLASS_PARTS: Record<ClassFilter, ListParams[]> = {
  all: [SORT],
  active: [{ ...SORT, status: "active" }],
  inactive: [
    { ...SORT, status: "completed" },
    { ...SORT, status: "inactive" },
  ],
};

/** Search: class, teacher or branch name, on the server. */
export const classParts = (filter: ClassFilter, search: string): ListParams[] =>
  CLASS_PARTS[filter].map((part) => ({ ...part, ...searchParam(search) }));

const getClasses = async (params: Record<string, string | number>) => {
  const { data } = await api.get("/classes", { params });
  if (Array.isArray(data)) return data.map(normalizeClass);
  return { ...data, items: (data?.items ?? []).map(normalizeClass) };
};

/** Students in the class; a paged list only has the number, not the students. */
export const classSize = (c: Pick<Class, "studentCount" | "studentIds">): number | undefined =>
  c.studentCount ?? c.studentIds?.length;

export type ClassCounts = Partial<Record<ClassFilter, number>>;

const countClasses = async (params: ListParams) =>
  totalOf(await getClasses({ ...params, page: 1, limit: 1 }).catch(() => null));

/** Numbers of the three tabs, whatever is searched; a missing one is shown as "—". */
export async function countByFilter(): Promise<ClassCounts> {
  const [all, active] = await Promise.all([countClasses({}), countClasses({ status: "active" })]);
  return {
    all,
    active,
    inactive: all === undefined || active === undefined ? undefined : Math.max(0, all - active),
  };
}

export function useAdminClassList(enabled: boolean, filter: ClassFilter, search: string) {
  const settled = useDebounced(search, SEARCH_WAIT_MS);
  const list = usePagedList<Class>(getClasses, enabled ? classParts(filter, settled) : null, LIST_FAILED);
  const [counts, setCounts] = useState<ClassCounts>({});
  const run = useRef(0);

  const loadCounts = useCallback(async () => {
    const id = ++run.current;
    const next = await countByFilter();
    if (id === run.current) setCounts(next);
  }, []);

  useEffect(() => {
    if (enabled) void loadCounts();
  }, [enabled, loadCounts]);

  return {
    ...list,
    counts,
    /** Everything again from page 1. False: the list could not be loaded. */
    reload() {
      void loadCounts();
      return list.reload();
    },
  };
}
