import { useEffect } from "react";
import { AppState } from "react-native";
import { useAuthStore } from "@/lib/stores/auth-store";
import { isWaiting, useOfflineAttendanceStore } from "./attendance-queue";

const RETRY_INTERVAL_MS = 60_000;

/**
 * Background sync for attendance saved while offline.
 * Mounted once in the tab layout. Retries:
 *  - when a teacher/admin session starts (app open / login)
 *  - when the app comes back to the foreground
 *  - every minute while something is still pending; a lesson closed between
 *    its two windows waits for the second one
 */
export function useAttendanceSync() {
  const userId = useAuthStore((s) => s.user?._id);
  const role = useAuthStore((s) => s.user?.role);
  const pendingCount = useOfflineAttendanceStore(
    (s) => s.items.filter(isWaiting).length,
  );

  // Not while the account must change its default password (server says 403).
  const mustChangePassword = useAuthStore((s) => s.mustChangePassword);
  const canMarkAttendance =
    (role === "teacher" || role === "admin") && !mustChangePassword;

  useEffect(() => {
    if (!userId || !canMarkAttendance) return;
    const store = useOfflineAttendanceStore.getState();
    store.load(userId).then(() => store.flush());
  }, [userId, canMarkAttendance]);

  useEffect(() => {
    if (!userId || !canMarkAttendance) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") useOfflineAttendanceStore.getState().flush();
    });
    return () => sub.remove();
  }, [userId, canMarkAttendance]);

  useEffect(() => {
    if (!userId || !canMarkAttendance || pendingCount === 0) return;
    const timer = setInterval(
      () => useOfflineAttendanceStore.getState().flush(true),
      RETRY_INTERVAL_MS,
    );
    return () => clearInterval(timer);
  }, [userId, canMarkAttendance, pendingCount]);
}
