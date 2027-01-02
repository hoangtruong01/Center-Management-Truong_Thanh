import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";
import api from "@/lib/api";
import { shiftUnread, unreadFor, type Unread } from "@/lib/notifications/unread";
import { addOlder, joinNewest, PAGE_SIZE, readPage } from "@/lib/paging/cursor-page";
import { translateErrorMessage, useAuthStore } from "./auth-store";

export interface Notification {
  _id: string;
  title: string;
  content: string;
  /** "assignment": new homework; "grade": homework graded. */
  type: "info" | "warning" | "success" | "error" | "assignment" | "grade" | "urgent" | "class_transfer" | "announcement";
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

/** The unread numbers cover every notification, not only the pages loaded so far. */
interface NotificationsState extends Unread {
  /** Pages loaded so far, newest first. */
  notifications: Notification[];
  /** Parent looking at one child: that child's and those not about a child. null: all. */
  studentId: string | null;
  /** null: nothing older. */
  nextCursor: string | null;
  loaded: boolean;
  isLoading: boolean;
  isLoadingMore: boolean;
  /** The next page failed: asked again only when the user taps "Thử lại". */
  moreFailed: boolean;
  error: string | null;

  /**
   * First page and the unread numbers. `silent`: refresh in the background, the
   * pages already loaded stay. `studentId` left out: same child as before.
   */
  fetchNotifications: (options?: { silent?: boolean; studentId?: string | null }) => Promise<void>;
  loadMore: () => Promise<void>;
  fetchUnreadCount: () => Promise<void>;
  /** A notification pushed by the server over the socket. */
  addIncoming: (raw: any) => void;
  markAsRead: (id: string) => Promise<void>;
  /**
   * `studentId`: only what that child's list has, pages not loaded included
   * (its own and those not about a child). null: everything. Throws when refused.
   */
  markAllAsRead: (studentId: string | null) => Promise<void>;
  /** Throws when the server refuses (e.g. 403 on a general notification). */
  deleteNotification: (id: string) => Promise<void>;
  /**
   * Same scope as markAllAsRead; general ones always stay. A server older than
   * e5ef416 ignores the child and deletes every child's notifications: this
   * app must not be released before that server is.
   */
  deleteAllNotifications: (studentId: string | null) => Promise<void>;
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

const isFor = (studentId: string | null) => (n: Notification) =>
  !studentId || !n.studentId || n.studentId === studentId;

// Empty is refused (400): left out when there is no child
const scopeParams = (studentId: string | null) => ({ params: studentId ? { studentId } : {} });

const pageParams = (studentId: string | null, before?: string) => ({
  params: { limit: PAGE_SIZE, ...(before ? { before } : {}), ...(studentId ? { studentId } : {}) },
});

const byNewest = (a: Notification, b: Notification) =>
  b.createdAt.getTime() - a.createdAt.getTime();

// When each socket notification arrived, so a list fetched at the same time
// (which may not contain it yet) does not wipe it out.
const liveReceivedAt = new Map<string, number>();

// Only the last list asked for is shown (the parent can switch child meanwhile)
let listSeq = 0;
// Unread numbers changed on the phone: a count asked before that is out of date
let unreadChanges = 0;

// Read state used to be kept on the device before BE-18; drop that leftover.
const clearLegacyReadState = (userId: string) => {
  AsyncStorage.removeItem(`notifications:readBroadcasts:${userId}`).catch(
    () => {},
  );
};

export const useNotificationsStore = create<NotificationsState>((set, get) => ({
  notifications: [],
  studentId: null,
  nextCursor: null,
  loaded: false,
  unreadCount: 0,
  unreadByStudent: {},
  isLoading: false,
  isLoadingMore: false,
  moreFailed: false,
  error: null,

  fetchNotifications: async (options) => {
    const { silent = false, studentId = get().studentId } = options ?? {};
    const counted = get().fetchUnreadCount();
    // Background refresh of a list nobody opened yet, or that is loading anyway
    if (silent && (!get().loaded || get().isLoading)) return counted;

    const startedAt = Date.now();
    const seq = ++listSeq;
    if (!silent) {
      set((s) => ({
        isLoading: true,
        error: null,
        moreFailed: false,
        studentId,
        // Another child: what is already here and fits, until the answer comes
        ...(studentId !== s.studentId
          ? { notifications: s.notifications.filter(isFor(studentId)), nextCursor: null }
          : {}),
      }));
    }
    try {
      const response = await api.get("/notifications", pageParams(studentId));
      if (seq !== listSeq) return;
      const page = readPage(response.data);
      const fetched = page.items.map(mapNotification).filter(isFor(studentId));
      const { notifications: before, nextCursor } = get();
      const { list, joined } = silent
        ? joinNewest(before, fetched)
        : { list: fetched, joined: false };

      // Socket notifications that arrived while this request was in flight
      const ids = new Set(list.map((n) => n._id));
      const arrivedMeanwhile = before.filter(
        (n) => !ids.has(n._id) && (liveReceivedAt.get(n._id) ?? 0) >= startedAt,
      );
      fetched.forEach((n) => liveReceivedAt.delete(n._id));

      set({
        notifications: arrivedMeanwhile.length ? [...arrivedMeanwhile, ...list].sort(byNewest) : list,
        nextCursor: joined ? nextCursor : page.nextCursor,
        loaded: true,
        isLoading: false,
        error: null,
      });

      const userId = useAuthStore.getState().user?._id;
      if (userId) clearLegacyReadState(userId);
    } catch (error: any) {
      if (seq !== listSeq || silent) return;
      set({ error: translateErrorMessage(error, "Không thể tải thông báo"), isLoading: false });
    }
    await counted;
  },

  loadMore: async () => {
    const { nextCursor, studentId, isLoading, isLoadingMore } = get();
    if (!nextCursor || isLoading || isLoadingMore) return;
    set({ isLoadingMore: true, moreFailed: false });
    // The list was loaded again meanwhile: this page may not follow it any more
    const isSameList = () => get().nextCursor === nextCursor && get().studentId === studentId;
    try {
      const response = await api.get("/notifications", pageParams(studentId, nextCursor));
      if (!isSameList()) return;
      const page = readPage(response.data);
      const older = page.items.map(mapNotification).filter(isFor(studentId));
      set((s) => ({ notifications: addOlder(s.notifications, older), nextCursor: page.nextCursor }));
    } catch {
      if (isSameList()) set({ moreFailed: true });
    } finally {
      set({ isLoadingMore: false });
    }
  },

  fetchUnreadCount: async () => {
    try {
      for (let tries = 0; tries < 3; tries++) {
        const changes = unreadChanges;
        const { data } = await api.get("/notifications/unread-count");
        // Read, deleted or received one while asking: ask again
        if (changes !== unreadChanges && tries < 2) continue;
        set({ unreadCount: Number(data?.count) || 0, unreadByStudent: data?.byStudent ?? {} });
        return;
      }
    } catch {
      // Keep the number shown; asked again on the next refresh or reconnect
    }
  },

  addIncoming: (raw: any) => {
    if (!raw?._id) return;
    const incoming = mapNotification(raw);
    const { notifications, studentId } = get();
    if (liveReceivedAt.has(incoming._id) || notifications.some((n) => n._id === incoming._id)) return;

    liveReceivedAt.set(incoming._id, Date.now());
    unreadChanges++;
    set((s) => ({
      // About another child than the one shown: only counted
      ...(isFor(studentId)(incoming) ? { notifications: [incoming, ...notifications] } : {}),
      ...(incoming.isRead ? {} : shiftUnread(s, [incoming], 1)),
    }));
  },

  markAsRead: async (id: string) => {
    const find = () => get().notifications.find((n) => n._id === id);
    if (find()?.isRead) return;
    try {
      await api.patch(`/notifications/${id}/read`);
      unreadChanges++;
      const target = find();
      // Opened from a push: may be older than the pages loaded
      if (!target) return get().fetchUnreadCount();
      if (target.isRead) return;
      set((s) => ({
        notifications: s.notifications.map((n) => (n._id === id ? { ...n, isRead: true } : n)),
        ...shiftUnread(s, [target], -1),
      }));
    } catch (error: any) {
      console.error("Error marking notification as read:", error);
    }
  },

  markAllAsRead: async (studentId) => {
    await api.patch("/notifications/read-all", undefined, scopeParams(studentId));
    unreadChanges++;
    set((s) => {
      const { others, otherIds } = unreadFor(s, studentId);
      return {
        notifications: s.notifications.map((n) =>
          isFor(studentId)(n) ? { ...n, isRead: true } : n,
        ),
        // Only the other children's are left
        unreadCount: others,
        unreadByStudent: Object.fromEntries(otherIds.map((id) => [id, s.unreadByStudent[id]])),
      };
    });
    await get().fetchUnreadCount();
  },

  deleteNotification: async (id: string) => {
    await api.delete(`/notifications/${id}`);
    unreadChanges++;
    set((s) => ({
      notifications: s.notifications.filter((n) => n._id !== id),
      ...shiftUnread(s, s.notifications.filter((n) => n._id === id && !n.isRead), -1),
    }));
  },

  deleteAllNotifications: async (studentId) => {
    await api.delete("/notifications", scopeParams(studentId));
    unreadChanges++;
    set((s) => ({
      notifications: s.notifications.filter((n) => n.isBroadcast || !isFor(studentId)(n)),
    }));
    // General ones of older pages take their place; asks the unread numbers too
    await get().fetchNotifications({ silent: true });
  },

  clearError: () => set({ error: null }),
}));
