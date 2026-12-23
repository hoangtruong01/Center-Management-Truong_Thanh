/**
 * Đặt lại mọi store (trừ auth) về trạng thái ban đầu khi đăng xuất, để người đăng nhập
 * sau trên cùng trình duyệt không thấy dữ liệu của người trước (lớp, điểm, học phí, chat...).
 * auth-store gọi file này bằng import() động để tránh vòng import.
 */
import { useAdminStatsStore } from "./admin-stats-store";
import { useAssessmentsStore } from "./assessments-store";
import { useAttendanceStore } from "./attendance-store";
import { useBranchesStore } from "./branches-store";
import { useChatStore } from "./chat-store";
import { useClassesStore } from "./classes-store";
import { useDocumentsStore } from "./documents-store";
import { useFinanceStore } from "./finance-store";
import { useIncidentsStore } from "./incidents-store";
import { useLeaderboardStore } from "./leaderboard-store";
import { useNotificationsStore } from "./notifications-store";
import { useOrdersStore } from "./orders-store";
import { useParentDashboardStore } from "./parent-dashboard-store";
import { usePaymentRequestsStore } from "./payment-requests-store";
import { usePaymentsStore } from "./payments-store";
import { useScheduleStore } from "./schedule-store";
import { useStudentDashboardStore } from "./student-dashboard-store";
import { useTuitionStore } from "./tuition-store";
import { useUsersStore } from "./users-store";

interface ResettableStore {
  getInitialState: () => unknown;
  setState: (state: never, replace: true) => void;
}

const STORES: ResettableStore[] = [
  useAdminStatsStore,
  useAssessmentsStore,
  useAttendanceStore,
  useBranchesStore,
  useChatStore,
  useClassesStore,
  useDocumentsStore,
  useFinanceStore,
  useIncidentsStore,
  useLeaderboardStore,
  useNotificationsStore,
  useOrdersStore,
  useParentDashboardStore,
  usePaymentRequestsStore,
  usePaymentsStore,
  useScheduleStore,
  useStudentDashboardStore,
  useTuitionStore,
  useUsersStore,
] as unknown as ResettableStore[];

export function resetAllStores() {
  for (const store of STORES) {
    try {
      store.setState(store.getInitialState() as never, true);
    } catch (error) {
      console.error("Không đặt lại được store:", error);
    }
  }
}
