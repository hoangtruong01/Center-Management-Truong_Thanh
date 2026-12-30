import { useEffect } from "react";
import { create } from "zustand";
import { leaveIdIn } from "@/lib/leave/open-leave";
import socketService, {
  NOTIFICATION_NEW_EVENT,
  type NotificationRealtimePayload,
} from "@/lib/socket";

/** Tăng lên mỗi khi có đơn đổi: danh sách, chi tiết, lịch và điểm danh đang mở cùng tải lại. */
const useVersion = create(() => ({ version: 0 }));

export const useLeaveVersion = () => useVersion((s) => s.version);
export const leaveChanged = () => useVersion.setState((s) => ({ version: s.version + 1 }));

/** Có đơn mới, hoặc đơn vừa được trả lời, trong lúc đang mở màn. */
export function useLeaveNotices() {
  useEffect(
    () =>
      socketService.subscribe(NOTIFICATION_NEW_EVENT, ({ link }: NotificationRealtimePayload) => {
        if (leaveIdIn(link)) leaveChanged();
      }),
    [],
  );
}
