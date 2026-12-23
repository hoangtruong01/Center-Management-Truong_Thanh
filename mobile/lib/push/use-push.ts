import { useEffect } from "react";
import { AppState } from "react-native";
import { router } from "expo-router";
import * as Notifications from "expo-notifications";
import { create } from "zustand";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useChildrenStore } from "@/lib/stores/children-store";
import { useNotificationsStore } from "@/lib/stores/notifications-store";
import {
  getPushPermission,
  getPushPreference,
  isPromptSnoozed,
  isPushAvailable,
  isRegisteredFor,
  PUSH_ENABLED,
  PushData,
  PushPermission,
  registerPushToken,
  requestPushPermission,
  routeForPush,
  setPushPreference,
  snoozePrompt,
  unregisterPushToken,
} from "./push";

// App open: the list is already updated by the socket, so no system banner.
if (PUSH_ENABLED) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

interface PushState {
  userId: string | null;
  permission: PushPermission;
  /** user's choice on this phone (null = never chose) */
  preference: "on" | "off" | null;
  registered: boolean;
  promptSnoozed: boolean;
  busy: boolean;
  refresh: (userId: string) => Promise<void>;
  /** "Bật thông báo" (card or switch). Returns the permission after asking. */
  enable: (userId: string) => Promise<PushPermission>;
  disable: (userId: string) => Promise<void>;
  snooze: (userId: string) => Promise<void>;
  reset: () => void;
}

export const usePushStore = create<PushState>((set, get) => ({
  userId: null,
  permission: "unavailable",
  preference: null,
  registered: false,
  promptSnoozed: true,
  busy: false,

  refresh: async (userId) => {
    if (!isPushAvailable()) {
      set({ userId, permission: "unavailable", registered: false, promptSnoozed: true });
      return;
    }
    const [permission, preference, promptSnoozed] = await Promise.all([
      getPushPermission(),
      getPushPreference(userId),
      isPromptSnoozed(userId),
    ]);
    let registered = await isRegisteredFor(userId);
    // Permission granted (also in Settings) and not turned off here: register
    if (permission === "granted" && preference !== "off") {
      registered = (await registerPushToken(userId)) === "registered";
    }
    if (useAuthStore.getState().user?._id !== userId) return; // logged out meanwhile
    set({ userId, permission, preference, registered, promptSnoozed });
  },

  enable: async (userId) => {
    set({ busy: true });
    try {
      let permission = await getPushPermission();
      if (permission === "undetermined") permission = await requestPushPermission();
      await setPushPreference(userId, permission === "granted" ? "on" : "off");
      let registered = false;
      if (permission === "granted") {
        registered = (await registerPushToken(userId)) === "registered";
      }
      set({
        permission,
        preference: permission === "granted" ? "on" : "off",
        registered,
      });
      return permission;
    } finally {
      set({ busy: false });
    }
  },

  disable: async (userId) => {
    set({ busy: true });
    try {
      await setPushPreference(userId, "off");
      await unregisterPushToken();
      set({ preference: "off", registered: false });
    } finally {
      set({ busy: false });
    }
  },

  snooze: async (userId) => {
    await snoozePrompt(userId);
    set({ promptSnoozed: true });
  },

  reset: () =>
    set({ userId: null, permission: "unavailable", preference: null, registered: false }),
}));

// ---------- Tap on a notification ----------

const handled = new Set<string>();

async function openFromPush(response: Notifications.NotificationResponse) {
  const id = response.notification.request.identifier;
  if (handled.has(id)) return;
  handled.add(id);
  try {
    Notifications.clearLastNotificationResponse();
  } catch {
    // older native module
  }

  const data = (response.notification.request.content.data || {}) as PushData;
  const { user } = useAuthStore.getState();

  // Parent: switch to the child the notification is about
  if (user?.role === "parent" && data.studentId) {
    const store = useChildrenStore.getState();
    if (store.children.length === 0) await store.fetchChildren(user._id).catch(() => {});
    const child = useChildrenStore
      .getState()
      .children.find((c) => String(c._id) === String(data.studentId));
    if (child) useChildrenStore.getState().setSelectedChild(child);
  }

  if (data.notificationId) {
    useNotificationsStore.getState().markAsRead(String(data.notificationId)).catch(() => {});
  }

  try {
    router.push(routeForPush(data) as any);
  } catch {
    router.push("/notifications" as any);
  }
}

/**
 * Mounted once in the tab layout. Registers the phone after login, re-checks
 * when the app comes back (the user may have changed Settings), and opens the
 * right screen for a tapped notification once the user is logged in and has
 * no password to change.
 */
export function usePushSetup() {
  const userId = useAuthStore((s) => s.user?._id);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const mustChangePassword = useAuthStore((s) => s.mustChangePassword);
  const ready = PUSH_ENABLED && isAuthenticated && !!userId && !mustChangePassword;

  useEffect(() => {
    if (!ready || !userId) return;
    usePushStore.getState().refresh(userId);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") usePushStore.getState().refresh(userId);
    });
    return () => sub.remove();
  }, [ready, userId]);

  useEffect(() => {
    if (!ready) return;
    // Opened by a tap while the app was closed
    const last = Notifications.getLastNotificationResponse();
    if (last) openFromPush(last);
    const sub = Notifications.addNotificationResponseReceivedListener(openFromPush);
    return () => sub.remove();
  }, [ready]);
}
