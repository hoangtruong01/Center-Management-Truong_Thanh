import { create } from "zustand";
import api from "@/lib/api";
import { logError } from "@/lib/log";
import { addOlder, joinNewest, PAGE_SIZE, type CursorPage } from "@/lib/paging/cursor-page";
import { notificationService } from "@/lib/services/notificationService.service";
import type { NotificationRealtimePayload } from "@/lib/socket";
import { translateErrorMessage } from "@/lib/stores/auth-store";

const KNOWN_TYPES = ["info", "success", "warning", "error", "reminder", "announcement"] as const;
type NotificationType = (typeof KNOWN_TYPES)[number];
const toType = (t?: string): NotificationType =>
  (KNOWN_TYPES as readonly string[]).includes(t ?? "") ? (t as NotificationType) : "info";

export interface Notification {
  _id: string;
  /** Không có = thông báo chung cho mọi người. */
  userId?: string | null;
  title: string;
  message: string;
  type: NotificationType;
  /** Màn của app để mở khi bấm. */
  link?: string;
  isRead: boolean;
  createdAt: string;
}

interface NotificationsState {
  /** Các trang đã tải, mới nhất trước. */
  notifications: Notification[];
  /** Con trỏ của trang kế tiếp, null = hết. Chỉ có nghĩa khi `loaded`. */
  nextCursor: string | null;
  /** Đã có trang đầu. */
  loaded: boolean;
  /** Đếm ở server, gồm cả thông báo chưa tải về. */
  unreadCount: number;
  /** Đang tải trang đầu hoặc trang kế tiếp. Tải lại ngầm thì không bật. */
  isLoading: boolean;
  /** Trang đầu hoặc trang kế tiếp bị lỗi, phần đã tải vẫn giữ. */
  error: string | null;
}

interface NotificationsActions {
  /** Trang mới nhất và số chưa đọc. Đã có sẵn danh sách thì ghép vào, không bỏ các trang cũ. */
  fetchNotifications: () => Promise<void>;
  /** Trang kế tiếp (trang đầu, nếu chưa tải được). */
  loadMore: () => Promise<void>;
  fetchUnreadCount: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  clearAll: () => Promise<void>;
  /** Thêm thông báo nhận qua socket ("notification:new"); bỏ qua nếu đã có. */
  addIncoming: (n: NotificationRealtimePayload) => void;
}

/** Bản ghi của BE, từ REST và socket giống nhau. */
const toNotification = (n: NotificationRealtimePayload): Notification => ({
  _id: n._id,
  userId: n.userId,
  title: n.title,
  message: n.body,
  type: toType(n.type),
  link: n.link,
  isRead: n.read,
  createdAt: n.createdAt,
});

async function getPage(before?: string): Promise<CursorPage<Notification>> {
  const { data } = await api.get<CursorPage<NotificationRealtimePayload>>("/notifications", {
    params: { limit: PAGE_SIZE, before },
  });
  return { items: data.items.map(toNotification), nextCursor: data.nextCursor };
}

/** Số lần danh sách đổi ở phía web: nhận thêm, đã đọc, đã xoá. */
let changes = 0;
const MAX_TRIES = 3;

/** Trong lúc chờ mà danh sách ở web vừa đổi thì câu trả lời có thể đã cũ: hỏi lại. */
async function askFresh<T>(ask: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    const before = changes;
    const answer = await ask();
    if (before === changes || tries === MAX_TRIES) return answer;
  }
}

/** Chỉ lần tải lại mới nhất được đổi danh sách. */
let latest = 0;

const EMPTY: CursorPage<Notification> = { items: [], nextCursor: null };
const listOf = ({ items, nextCursor }: CursorPage<Notification>) => ({
  notifications: items,
  nextCursor,
});
const unreadIn = (list: Notification[]) => list.filter((n) => !n.isRead).length;
const loadError = (error: unknown) => translateErrorMessage(error, "Không thể tải thông báo");

export const useNotificationsStore = create<
  NotificationsState & NotificationsActions
>((set, get) => ({
  notifications: [],
  nextCursor: null,
  loaded: false,
  unreadCount: 0,
  isLoading: false,
  error: null,

  fetchNotifications: async () => {
    void get().fetchUnreadCount();
    const request = ++latest;
    if (!get().loaded) set({ isLoading: true, error: null });
    try {
      const page = await askFresh(() => getPage());
      if (request !== latest) return;
      set((s) => ({
        // Chưa có trang đầu thì những gì đang có chỉ là thông báo vừa nhận qua socket.
        ...listOf(
          joinNewest(
            s.loaded ? { items: s.notifications, nextCursor: s.nextCursor } : EMPTY,
            page,
          ),
        ),
        loaded: true,
        error: null,
        isLoading: s.loaded && s.isLoading,
      }));
    } catch (error) {
      logError("Không tải được thông báo:", error);
      if (request === latest && !get().loaded) {
        set({ isLoading: false, error: loadError(error) });
      }
    }
  },

  loadMore: async () => {
    const { loaded, nextCursor, isLoading } = get();
    if (isLoading) return;
    if (!loaded) return get().fetchNotifications();
    if (!nextCursor) return;

    set({ isLoading: true, error: null });
    // Danh sách vừa được thay bằng trang mới hơn: trang này không còn nối tiếp nữa.
    const follows = () => get().nextCursor === nextCursor;
    try {
      const page = await askFresh(() => getPage(nextCursor));
      if (follows()) set((s) => listOf(addOlder(s.notifications, page)));
    } catch (error) {
      logError("Không tải được trang thông báo kế tiếp:", error);
      if (follows()) set({ error: loadError(error) });
    } finally {
      set({ isLoading: false });
    }
  },

  fetchUnreadCount: async () => {
    try {
      const { data } = await askFresh(() =>
        api.get<{ count: number }>("/notifications/unread-count"),
      );
      set({ unreadCount: data.count });
    } catch (error) {
      // Giữ số đang hiện; lần tải lại sau sẽ hỏi lại.
      logError("Không lấy được số thông báo chưa đọc:", error);
    }
  },

  markAsRead: async (id) => {
    await api.patch(`/notifications/${id}/read`);
    changes++;
    set((s) => {
      const target = s.notifications.find((n) => n._id === id);
      if (!target || target.isRead) return {};
      return {
        notifications: s.notifications.map((n) => (n._id === id ? { ...n, isRead: true } : n)),
        unreadCount: Math.max(0, s.unreadCount - 1),
      };
    });
  },

  markAllAsRead: async () => {
    await api.patch("/notifications/read-all");
    changes++;
    set((s) => ({
      notifications: s.notifications.map((n) => ({ ...n, isRead: true })),
      unreadCount: 0,
    }));
    await get().fetchUnreadCount();
  },

  deleteNotification: async (id) => {
    await notificationService.delete(id);
    changes++;
    set((s) => ({
      notifications: s.notifications.filter((n) => n._id !== id),
      unreadCount: Math.max(
        0,
        s.unreadCount - unreadIn(s.notifications.filter((n) => n._id === id)),
      ),
    }));
  },

  clearAll: async () => {
    await notificationService.deleteAll();
    changes++;
    // BE chỉ xoá thông báo riêng của người gọi; thông báo chung (không userId) vẫn còn.
    set((s) => {
      const notifications = s.notifications.filter((n) => !n.userId);
      return { notifications, unreadCount: unreadIn(notifications) };
    });
    // Thông báo chung nằm ở các trang chưa tải.
    await get().fetchNotifications();
  },

  addIncoming: (n) => {
    if (get().notifications.some((x) => x._id === n._id)) return;
    changes++;
    set((s) => ({
      notifications: [toNotification(n), ...s.notifications],
      unreadCount: s.unreadCount + (n.read ? 0 : 1),
    }));
  },
}));
