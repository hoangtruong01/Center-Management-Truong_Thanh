import { create } from "zustand";
import {
  fetchBatch,
  fetchCounts,
  isTaken,
  MSG_LOAD,
  MSG_RELOADED,
  MSG_TAKEN,
  type Counts,
  type RequestFilter,
  type RequestItem,
} from "@/lib/approvals/requests";
import { friendlyError } from "@/lib/errors";

/**
 * "Yêu cầu cần xử lý": the list, the numbers on the admin home and the request
 * being read. Never holds a password.
 */
interface RequestsState {
  counts: Counts | null;
  filter: RequestFilter;
  items: RequestItem[];
  page: number;
  hasMore: boolean;
  isLoading: boolean;
  isLoadingMore: boolean;
  error: string | null;
  /** Amber line above the list, e.g. someone else was first. */
  notice: string | null;
  current: RequestItem | null;
  /** Just handled: the list shows it sliding out when the admin comes back to it. */
  leaving: { item: RequestItem; at: number } | null;

  loadCounts: () => Promise<void>;
  /** Loads from the top; a new filter clears what is shown. */
  load: (change?: Partial<RequestFilter>) => Promise<void>;
  loadMore: () => Promise<void>;
  open: (item: RequestItem) => void;
  /** The request was handled here: shown as closed, taken off the waiting list. */
  done: (item: RequestItem) => void;
  /** The handled request has left the screen. */
  gone: () => void;
  /** Handled elsewhere meanwhile: reloads and says so. True when it was that. */
  handleTaken: (error: unknown) => boolean;
}

export const NO_FILTER: RequestFilter = { closed: false, type: null, q: "" };
/** The waiting requests with the one just handled still at its place. */
export const withLeaving = ({ items, leaving }: Pick<RequestsState, "items" | "leaving">): RequestItem[] =>
  leaving ? [...items.slice(0, leaving.at), leaving.item, ...items.slice(leaving.at)] : items;

/** Only the latest list request may change the list. */
let latest = 0;

export const useRequestsStore = create<RequestsState>((set, get) => ({
  counts: null,
  filter: NO_FILTER,
  items: [],
  page: 0,
  hasMore: false,
  isLoading: false,
  isLoadingMore: false,
  error: null,
  notice: null,
  current: null,
  leaving: null,

  loadCounts: async () => {
    try {
      set({ counts: await fetchCounts() });
    } catch {
      // Only a shortcut on the home screen: keep the last numbers, the list
      // itself reports what went wrong.
    }
  },

  load: async (change) => {
    const req = ++latest;
    const filter = { ...get().filter, ...change };
    set({
      filter,
      isLoading: true,
      isLoadingMore: false,
      error: null,
      notice: null,
      leaving: null,
      ...(change ? { items: [], hasMore: false } : {}),
    });
    try {
      const b = await fetchBatch(filter, 0, [], get().counts?.leave_request !== undefined);
      if (req === latest) set({ ...b, isLoading: false });
    } catch (error) {
      if (req === latest) set({ isLoading: false, error: friendlyError(error, MSG_LOAD) });
    }
  },

  loadMore: async () => {
    const { filter, items, page, hasMore, isLoading, isLoadingMore } = get();
    if (!hasMore || isLoading || isLoadingMore) return;
    const req = ++latest;
    set({ isLoadingMore: true, error: null });
    try {
      const b = await fetchBatch(filter, page, items, get().counts?.leave_request !== undefined);
      if (req !== latest) return;
      set((s) => ({ ...b, items: [...s.items, ...b.items], isLoadingMore: false }));
    } catch (error) {
      if (req === latest) set({ isLoadingMore: false, error: friendlyError(error, MSG_LOAD) });
    }
  },

  open: (item) => set({ current: item, notice: null }),

  done: (item) => {
    const at = get().items.findIndex((r) => r._id === item._id);
    set((s) => ({
      current: item,
      leaving: at < 0 ? null : { item: s.items[at], at },
      items: s.items.filter((r) => r._id !== item._id),
      // The rest moved up by one: read the last page again next time.
      page: Math.max(0, s.page - 1),
    }));
    void get().loadCounts();
  },

  gone: () => set({ leaving: null }),

  handleTaken: (error) => {
    if (!isTaken(error)) return false;
    void get()
      .load()
      .then(() => set((s) => ({ notice: s.error ? MSG_TAKEN : `${MSG_TAKEN} ${MSG_RELOADED}` })));
    return true;
  },
}));
