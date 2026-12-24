import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";
import api from "@/lib/api";
import { translateErrorMessage, useAuthStore } from "./auth-store";

export interface Notification {
  _id: string;
  title: string;
  content: string;
  /** "assignment": new homework; "grade": homework graded. */
  type: "info" | "warning" | "success" | "error" | "assignment" | "grade" | "urgent" | "class_transfer";
  userId: string | null;
  /** Set when the notification is about one student (e.g. a parent's child). */
  studentId: string | null;
  /** Optional in-app path to open, e.g. "/assignments/<id>". Always pass
   *  through routeForPush before navigating. */
  link: string | null;
  /** General notification for everyone (no userId). Only admins may delete it. */
  isBroadcast: boolean;
  isRead: boolean;
  createdAt: Date;
}

interface NotificationsState {
  notifications: Notification[];
  unreadCount: number;
  isLoading: boolean;
  error: string | null;

  /** `silent`: refresh in the background without the loading spinner. */
  fetchNotifications: (options?: { silent?: boolean }) => Promise<void>;
  /** A notification pushed by the server over the socket. */
  addIncoming: (raw: any) => void;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  /** Throws when the server refuses (e.g. 403 on a general notification). */
  deleteNotification: (id: string) => Promise<void>;
  deleteAllNotifications: () => Promise<void>;
  clearError: () => void;
}

/** Whether the signed-in user may delete this notification. */
export const canDeleteNotification = (n: Notification) =>
  !n.isBroadcast || useAuthStore.getState().user?.role === "admin";

const toId = (value: any): string | null => {
  if (!value) return null;
  if (typeof value === "object") return value._id ? String(value._id) : null;
  return String(value);
};

const mapNotification = (n: any): Notification => {
  const ownerId = toId(n.userId);
  return {
    ...n,
    _id: String(n._id),
    userId: ownerId,
    studentId: toId(n.studentId),
    link: typeof n.link === "string" && n.link.trim() ? n.link.trim() : null,
    isBroadcast: !ownerId,
    // Backend uses 'read', frontend uses 'isRead'. Since BE-18 it is the
    // caller's own read state, general notifications included.
    isRead: !!(n.read !== undefined ? n.read : n.isRead),
    // Backend uses 'body', frontend uses 'content'
    content: n.body || n.content,
    createdAt: new Date(n.createdAt),
  };
};

const countUnread = (notifications: Notification[]) =>
  notifications.filter((n) => !n.isRead).length;

const byNewest = (a: Notification, b: Notification) =>
  b.createdAt.getTime() - a.createdAt.getTime();

// When each socket notification arrived, so a list fetched at the same time
// (which may not contain it yet) does not wipe it out.
const liveReceivedAt = new Map<string, number>();

// Read state used to be kept on the device before BE-18; drop that leftover.
const clearLegacyReadState = (userId: string) => {
  AsyncStorage.removeItem(`notifications:readBroadcasts:${userId}`).catch(
    () => {},
  );
};

export const useNotificationsStore = create<NotificationsState>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  isLoading: false,
  error: null,

  fetchNotifications: async (options) => {
    const silent = !!options?.silent;
    const startedAt = Date.now();
    if (silent) set({ error: null });
    else set({ isLoading: true, error: null });
    try {
      const response = await api.get("/notifications");
      const dataNotifications = Array.isArray(response.data)
        ? response.data
        : response.data.notifications || [];

      const fetched: Notification[] = dataNotifications.map(mapNotification);
      const fetchedIds = new Set(fetched.map((n) => n._id));
      // Socket notifications that arrived while this request was in flight
      const arrivedMeanwhile = get().notifications.filter(
        (n) =>
          !fetchedIds.has(n._id) &&
          (liveReceivedAt.get(n._id) ?? 0) >= startedAt,
      );
      fetched.forEach((n) => liveReceivedAt.delete(n._id));

      const notifications = [...arrivedMeanwhile, ...fetched].sort(byNewest);
      set({
        notifications,
        unreadCount: countUnread(notifications),
        isLoading: false,
      });

      const userId = useAuthStore.getState().user?._id;
      if (userId) clearLegacyReadState(userId);
    } catch (error: any) {
      const errorMessage = translateErrorMessage(
        error,
        "Không thể tải thông báo"
      );
      set({ error: silent ? null : errorMessage, isLoading: false });
    }
  },

  addIncoming: (raw: any) => {
    if (!raw?._id) return;
    const incoming = mapNotification(raw);
    const { notifications } = get();
    if (notifications.some((n) => n._id === incoming._id)) return;

    liveReceivedAt.set(incoming._id, Date.now());
    const updated = [incoming, ...notifications];
    set({ notifications: updated, unreadCount: countUnread(updated) });
  },

  markAsRead: async (id: string) => {
    const target = get().notifications.find((n) => n._id === id);
    if (!target || target.isRead) return;
    try {
      await api.patch(`/notifications/${id}/read`);
      const updated = get().notifications.map((n) =>
        n._id === id ? { ...n, isRead: true } : n
      );
      set({ notifications: updated, unreadCount: countUnread(updated) });
    } catch (error: any) {
      console.error("Error marking notification as read:", error);
    }
  },

  markAllAsRead: async () => {
    try {
      await api.patch("/notifications/read-all");
      const updated = get().notifications.map((n) => ({ ...n, isRead: true }));
      set({ notifications: updated, unreadCount: 0 });
    } catch (error: any) {
      console.error("Error marking all notifications as read:", error);
    }
  },

  deleteNotification: async (id: string) => {
    await api.delete(`/notifications/${id}`);
    const updated = get().notifications.filter((n) => n._id !== id);
    set({ notifications: updated, unreadCount: countUnread(updated) });
  },

  deleteAllNotifications: async () => {
    try {
      // Server deletes the user's own notifications only; general ones stay.
      await api.delete("/notifications");
      const remaining = get().notifications.filter((n) => n.isBroadcast);
      set({ notifications: remaining, unreadCount: countUnread(remaining) });
    } catch (error: any) {
      console.error("Error deleting all notifications:", error);
    }
  },

  clearError: () => set({ error: null }),
}));
