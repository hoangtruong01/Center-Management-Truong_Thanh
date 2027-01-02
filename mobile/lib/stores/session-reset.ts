import type { StoreApi, UseBoundStore } from "zustand";
import { abortSessionRequests } from "../api";
import { useAnnouncementsStore } from "./announcements-store";
import { useAttendanceStore } from "./attendance-store";
import { useChatStore } from "./chat-store";
import { useChildrenStore } from "./children-store";
import { useClassesStore } from "./classes-store";
import { useDoneStore } from "./done-store";
import { useFeedbackStore } from "./feedback-store";
import { useFinanceStore } from "./finance-store";
import { useIncidentsStore } from "./incidents-store";
import { useLeaderboardStore } from "./leaderboard-store";
import { useNotificationsStore } from "./notifications-store";
import { usePaymentRequestsStore } from "./payment-requests-store";
import { usePaymentsStore } from "./payments-store";
import { useRequestsStore } from "./requests-store";
import { useScheduleStore } from "./schedule-store";
import { useSessionsStore } from "./sessions-store";
import { useUsersStore } from "./users-store";
import { useOfflineAttendanceStore } from "../offline/attendance-queue";
import { clearKeptSheets } from "../attendance/sheet-rows";
import { clearStudentWeeks } from "../schedule/student-weeks";
import { clearSavedCopies } from "../offline/saved-copy-status";
import { usePendingPaymentsStore } from "../payments/pending-payments";
import { useArchivedSessionsStore } from "../archive/archived-sessions";

type AnyStore = UseBoundStore<StoreApi<any>>;

/**
 * Clears every store that holds data belonging to the signed-in account, so the
 * next account on this device never sees the previous user's classes, grades,
 * children, payments, chats…
 *
 * Intentionally NOT reset (device-level, not account data):
 *  - ui-store (theme)
 *  - branches-store (branch picked on the login screen)
 *  - auth-store (handled by logout itself)
 *
 * Pending offline attendance is kept on disk per user and only unloaded from
 * memory, so a teacher who logs out before syncing does not lose it.
 */
export function resetSessionStores() {
  // First cancel / drop the requests of the ending session: a slow answer
  // must not land in the stores we are about to clear.
  abortSessionRequests();

  // Chat owns a socket connection: use its own reset to disconnect it.
  try {
    useChatStore.getState().reset();
  } catch (e) {
    console.error("[session-reset] chat reset failed", e);
  }

  const stores: AnyStore[] = [
    useAnnouncementsStore,
    useArchivedSessionsStore,
    useAttendanceStore,
    useChildrenStore,
    useClassesStore,
    useDoneStore,
    useFeedbackStore,
    useFinanceStore,
    useIncidentsStore,
    useLeaderboardStore,
    useNotificationsStore,
    usePaymentRequestsStore,
    usePaymentsStore,
    useRequestsStore,
    useScheduleStore,
    useSessionsStore,
    useUsersStore,
  ];

  for (const store of stores) {
    try {
      store.setState(store.getInitialState(), true);
    } catch (e) {
      console.error("[session-reset] store reset failed", e);
    }
  }

  // Copies of the timetable, fees and grades kept for offline reading
  void clearSavedCopies();
  clearKeptSheets();
  clearStudentWeeks();

  useOfflineAttendanceStore.getState().unload();
  // Pending PayOS ids stay on disk for that account, checked after next login
  usePendingPaymentsStore.getState().unload();
}
