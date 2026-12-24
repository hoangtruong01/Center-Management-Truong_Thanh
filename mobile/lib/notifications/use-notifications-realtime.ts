import { useEffect } from "react";
import socketService from "@/lib/socket";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useNotificationsStore } from "@/lib/stores/notifications-store";

/**
 * Live notifications over the socket shared with chat. The server joins the
 * socket to the user's room and the "authenticated" room by itself and emits
 * "notification:new"; nothing has to be sent to subscribe.
 *
 * After a reconnect the list is re-fetched to pick up what was missed while
 * offline. Mounted once in the tab layout, for every role (parents have no
 * chat screen, so the socket must not depend on chat).
 */
export function useNotificationsRealtime() {
  const userId = useAuthStore((s) => s.user?._id);
  const hasToken = useAuthStore((s) => !!s.accessToken);
  const mustChangePassword = useAuthStore((s) => s.mustChangePassword);

  useEffect(() => {
    if (!userId || !hasToken || mustChangePassword) return;
    const token = useAuthStore.getState().accessToken;
    if (!token) return;

    // Token refreshes are passed to the socket by the auth store.
    socketService.connect(token);
    let connectedBefore = socketService.isConnected();

    const stopNew = socketService.subscribe("notification:new", (payload) => {
      // Ignore an event that lands while the account is being switched
      if (useAuthStore.getState().user?._id !== userId) return;
      useNotificationsStore.getState().addIncoming(payload);
    });

    const stopConnect = socketService.subscribe("connect", () => {
      if (connectedBefore) {
        useNotificationsStore.getState().fetchNotifications({ silent: true });
      }
      connectedBefore = true;
    });

    return () => {
      stopNew();
      stopConnect();
    };
  }, [userId, hasToken, mustChangePassword]);
}
