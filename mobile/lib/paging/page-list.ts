import { friendlyError } from "@/lib/errors";
import { addOlder } from "@/lib/paging/cursor-page";

/**
 * Long lists the server sends by page number (accounts, classes):
 * GET …?page=1&limit=50&… → { items, total, page, limit }.
 */
export const LIST_LIMIT = 50;
export const SEARCH_WAIT_MS = 300;
/** The server refuses a longer search text. */
export const SEARCH_MAX = 100;
export const MSG_MORE_FAILED = "Chưa tải được phần tiếp theo.";

export type ListParams = Record<string, string>;
export type GetPage = (params: Record<string, string | number>) => Promise<any>;

/** `q` for a search text: an empty one is not sent. */
export function searchParam(text: string): ListParams {
  const q = text.trim().slice(0, SEARCH_MAX).trim();
  return q ? { q } : {};
}

/** How many records match; undefined when the server did not say. */
export function totalOf(data: any): number | undefined {
  if (Array.isArray(data)) return data.length;
  return typeof data?.total === "number" ? data.total : undefined;
}

/** `part`: which query of the list. */
interface Position {
  part: number;
  page: number;
}

const START: Position = { part: 0, page: 1 };

/**
 * The next page. A list can be made of several queries shown one after the
 * other; a query that ends early is completed with the start of the next one.
 */
async function loadFrom<T>(get: GetPage, parts: ListParams[], from: Position) {
  const items: T[] = [];
  let next: Position | null = from;
  while (next && items.length < LIST_LIMIT) {
    const at: Position = next;
    const data = await get({ ...parts[at.part], page: at.page, limit: LIST_LIMIT });
    // A server without paging answers a plain array: everything at once
    const got: T[] = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
    items.push(...got);
    const more = !Array.isArray(data) && got.length > 0 && at.page * LIST_LIMIT < (totalOf(data) ?? 0);
    if (more) next = { part: at.part, page: at.page + 1 };
    else next = at.part + 1 < parts.length ? { part: at.part + 1, page: 1 } : null;
  }
  return { items, next };
}

export interface PagedState<T> {
  items: T[];
  /** First page: a new filter, or a reload with the old items still shown. */
  loading: boolean;
  loadingMore: boolean;
  /** The first page failed. */
  error: string | null;
  /** The next page failed; the loaded items stay. */
  moreError: string | null;
}

export const emptyList = { items: [], loading: true, loadingMore: false, error: null, moreError: null };

export function createPagedList<T extends { _id: string }>(
  get: GetPage,
  errorText: string,
  onChange: (state: PagedState<T>) => void,
) {
  let state: PagedState<T> = emptyList;
  let parts: ListParams[] = [{}];
  let next: Position | null = null;
  // Only the latest first page may write; a next page belongs to one first page
  let run = 0;

  const set = (patch: Partial<PagedState<T>>) => {
    state = { ...state, ...patch };
    onChange(state);
  };

  /** From page 1 with the same filter; the shown items stay until the answer. False: it failed. */
  async function reload(): Promise<boolean> {
    const id = ++run;
    set({ loading: true, loadingMore: false, error: null, moreError: null });
    try {
      const got = await loadFrom<T>(get, parts, START);
      if (id !== run) return true;
      next = got.next;
      set({ items: addOlder([], got.items), loading: false });
      return true;
    } catch (error) {
      if (id !== run) return true;
      set({ loading: false, error: friendlyError(error, errorText) });
      return false;
    }
  }

  async function loadNext() {
    if (!next || state.loading || state.loadingMore) return;
    const id = run;
    set({ loadingMore: true, moreError: null });
    try {
      const got = await loadFrom<T>(get, parts, next);
      if (id !== run) return;
      next = got.next;
      set({ items: addOlder(state.items, got.items), loadingMore: false });
    } catch {
      if (id === run) set({ loadingMore: false, moreError: MSG_MORE_FAILED });
    }
  }

  return {
    /** Another filter: the old items go away at once. */
    show(newParts: ListParams[]) {
      parts = newParts;
      next = null;
      set({ items: [] });
      return reload();
    },
    reload,
    /** End of the list reached. After an error only "Thử lại" asks again. */
    async loadMore() {
      if (!state.error && !state.moreError) await loadNext();
    },
    async retry() {
      if (state.error) await reload();
      else await loadNext();
    },
    /** The screen is closed: a late answer changes nothing. */
    stop() {
      run++;
    },
  };
}
