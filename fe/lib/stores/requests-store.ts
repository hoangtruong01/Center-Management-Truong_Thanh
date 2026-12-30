import { create } from "zustand";
import {
  errorText,
  fetchBatch,
  fetchCounts,
  findRequest,
  isClosed,
  isTaken,
  MSG_LOAD,
  MSG_RELOADED,
  takenNotice,
  type RequestCounts,
  type RequestFilter,
  type RequestItem,
} from "@/lib/approvals/requests";
import { markListsStale } from "./cached-load";

/**
 * "Yêu cầu cần xử lý": danh sách, số việc chờ trên menu và yêu cầu đang xem.
 * Không bao giờ giữ mật khẩu.
 */
interface RequestsState {
  counts: RequestCounts | null;
  filter: RequestFilter;
  items: RequestItem[];
  page: number;
  hasMore: boolean;
  isLoading: boolean;
  isLoadingMore: boolean;
  error: string | null;
  /** Câu báo khi người khác vừa xử lý trước. */
  notice: string | null;
  current: RequestItem | null;

  loadCounts: () => Promise<void>;
  /** Mở màn: bỏ bộ lọc cũ, tải lại, chọn sẵn yêu cầu đầu tiên. */
  start: () => Promise<void>;
  /** Tải lại từ đầu; đổi bộ lọc thì xoá danh sách đang hiện. */
  load: (change?: Partial<RequestFilter>) => Promise<void>;
  loadMore: () => Promise<void>;
  open: (item: RequestItem) => void;
  /** Thông báo dẫn tới một yêu cầu không mở được. */
  tell: (notice: string) => void;
  /** Vừa xử lý xong. `show`: mở lại yêu cầu này dù đang xem cái khác (có mật khẩu tạm). */
  done: (item: RequestItem, show?: boolean) => void;
  /** Người khác xử lý trước: tải lại và báo. Trả false nếu là lỗi khác. */
  handleTaken: (error: unknown, item: RequestItem) => Promise<boolean>;
}

const NO_FILTER: RequestFilter = { status: "pending", type: null, q: "", branchId: "", classId: "" };
/** Chỉ lần tải danh sách mới nhất được đổi danh sách. */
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

  loadCounts: async () => {
    try {
      set({ counts: await fetchCounts() });
    } catch {
      // Chỉ là số trên menu: giữ số cũ, lỗi thật hiện ở danh sách.
    }
  },

  start: async () => {
    set({ current: null });
    await get().load(NO_FILTER);
    set((s) => ({ current: s.current ?? s.items[0] ?? null }));
  },

  load: async (change) => {
    const request = ++latest;
    const filter = { ...get().filter, ...change };
    set({
      filter,
      isLoading: true,
      isLoadingMore: false,
      error: null,
      notice: null,
      ...(change ? { items: [], hasMore: false } : {}),
    });
    try {
      const batch = await fetchBatch(filter);
      if (request === latest) set({ ...batch, isLoading: false });
    } catch (error) {
      if (request === latest) set({ isLoading: false, error: errorText(error, MSG_LOAD) });
    }
  },

  loadMore: async () => {
    const { filter, items, page, hasMore, isLoading, isLoadingMore } = get();
    if (!hasMore || isLoading || isLoadingMore) return;
    const request = ++latest;
    set({ isLoadingMore: true, error: null });
    try {
      const batch = await fetchBatch(filter, page, items);
      if (request !== latest) return;
      set((s) => ({ ...batch, items: [...s.items, ...batch.items], isLoadingMore: false }));
    } catch (error) {
      if (request === latest) set({ isLoadingMore: false, error: errorText(error, MSG_LOAD) });
    }
  },

  open: (item) => set({ current: item, notice: null }),

  tell: (notice) => set({ notice }),

  done: (item, show = false) => {
    markListsStale(); // duyệt đăng ký thì có thêm tài khoản
    set((s) => ({
      notice: null,
      current: show || s.current?._id === item._id ? item : s.current,
      ...(s.filter.status === "pending"
        ? {
            items: s.items.filter((r) => r._id !== item._id),
            // Các yêu cầu sau dồn lên một chỗ: lần tải thêm tới đọc lại trang cuối.
            page: Math.max(0, s.page - 1),
          }
        : { items: s.items.map((r) => (r._id === item._id ? item : r)) }),
    }));
    void get().loadCounts();
    // Hết phần đang hiện nhưng hàng chờ vẫn còn: đọc tiếp, không báo nhầm là đã xử lý hết.
    if (get().items.length === 0) void get().loadMore();
  },

  handleTaken: async (error, item) => {
    if (!isTaken(error)) return false;
    const [found] = await Promise.all([findRequest(item).catch(() => null), get().load()]);
    set((s) => ({
      notice: s.error ? takenNotice(error) : `${takenNotice(error)} ${MSG_RELOADED}`,
      current:
        s.current?._id !== item._id ? s.current : found && isClosed(found) ? found : null,
    }));
    return true;
  },
}));
