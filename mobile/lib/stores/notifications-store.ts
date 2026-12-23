import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";
import api from "@/lib/api";
import { translateErrorMessage, useAuthStore } from "./auth-store";

export interface Notification {
  _id: string;
  title: string;
  content: string;
  type: "info" | "warning" | "success" | "error";
  userId: string | null;
  /**
   * General notification for everyone (no userId). The server keeps a single
   * shared read flag for it, so it cannot be marked read per user there, and
   * only admins may delete it.
   */
  isBroadcast: boolean;
  isRead: boolean;
  createdAt: Date;
}

interface NotificationsState {
  notifications: Notification[];
  unreadCount: number;
  isLoading: boolean;
  error: string | null;

  fetchNotifications: () => Promise<void>;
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

// Read state of general notifications is kept on this device, per account,
// because the server flag is shared by every user.
const readBroadcastsKey = (userId: string) =>
  `notifications:readBroadcasts:${userId}`;

const currentUserId = () => useAuthStore.getState().user?._id;

const loadReadBroadcasts = async (userId: string): Promise<Set<string>> => {
  try {
    const raw = await AsyncStorage.getItem(readBroadcastsKey(userId));
    const ids = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(ids) ? ids : []);
  } catch {
    return new Set();
  }
};

const saveReadBroadcasts = async (userId: string, ids: string[]) => {
  try {
    await AsyncStorage.setItem(readBroadcastsKey(userId), JSON.stringify(ids));
  } catch (e) {
    console.error("[notifications] save read state failed", e);
  }
};

/** Remembers every general notification currently marked read in the list. */
const persistBroadcastReads = (notifications: Notification[]) => {
  const userId = currentUserId();
  if (!userId) return;
  const ids = notifications
    .filter((n) => n.isBroadcast && n.isRead)
    .map((n) => n._id);
  saveReadBroadcasts(userId, ids);
};

const countUnread = (notifications: Notification[]) =>
  notifications.filter((n) => !n.isRead).length;

const toId = (value: any): string | null => {
  if (!value) return null;
  if (typeof value === "object") return value._id ? String(value._id) : null;
  return String(value);
};

export const useNotificationsStore = create<NotificationsState>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  isLoading: false,
  error: null,

  fetchNotifications: async () => {
    set({ isLoading: true, error: null });
    try {
      const userId = currentUserId();
      const [response, readBroadcasts] = await Promise.all([
        api.get("/notifications"),
        userId ? loadReadBroadcasts(userId) : Promise.resolve(new Set<string>()),
      ]);
      const dataNotifications = Array.isArray(response.data)
        ? response.data
        : response.data.notifications || [];

      // Map backend data to frontend notification interface
      const notifications: Notification[] = dataNotifications.map((n: any) => {
        const ownerId = toId(n.userId);
        const isBroadcast = !ownerId;
        // Backend uses 'read', frontend uses 'isRead'
        const serverRead = n.read !== undefined ? n.read : n.isRead;
        return {
          ...n,
          userId: ownerId,
          isBroadcast,
          isRead: isBroadcast
            ? !!serverRead || readBroadcasts.has(String(n._id))
            : !!serverRead,
          // Backend uses 'body', frontend uses 'content'
          content: n.body || n.content,
          // Parse date
          createdAt: new Date(n.createdAt),
        };
      });

      set({
        notifications,
        unreadCount: countUnread(notifications),
        isLoading: false,
      });
      // Drops ids of general notifications that no longer exist
      persistBroadcastReads(notifications);
    } catch (error: any) {
      const errorMessage = translateErrorMessage(
        error,
        "Không thể tải thông báo"
      );
      set({ error: errorMessage, isLoading: false });
    }
  },

  markAsRead: async (id: string) => {
    const target = get().notifications.find((n) => n._id === id);
    if (!target || target.isRead) return;
    try {
      // The server ignores read on general notifications: keep it on device.
      if (!target.isBroadcast) {
        await api.patch(`/notifications/${id}/read`);
      }
      const updated = get().notifications.map((n) =>
        n._id === id ? { ...n, isRead: true } : n
      );
      set({ notifications: updated, unreadCount: countUnread(updated) });
      if (target.isBroadcast) persistBroadcastReads(updated);
    } catch (error: any) {
      console.error("Error marking notification as read:", error);
    }
  },

  markAllAsRead: async () => {
    try {
      // Server marks the user's own notifications only.
      await api.patch("/notifications/read-all");
      const updated = get().notifications.map((n) => ({ ...n, isRead: true }));
      set({ notifications: updated, unreadCount: 0 });
      persistBroadcastReads(updated);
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
