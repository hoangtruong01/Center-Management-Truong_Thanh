/** "Việc cần làm" ở Tổng quan của quản trị: yêu cầu chờ, buổi học chờ duyệt, tiền mặt chờ xác nhận, khoản thu quá hạn. */
import api from "@/lib/api";
import { ALL_TYPES, fetchCounts, timeText, type RequestItem } from "@/lib/approvals/requests";
import type { ScheduleSession } from "@/lib/schedule/week-schedule";
import { addDays } from "@/lib/schedule/week";
import { shortMoney } from "@/lib/overview/text";
import type { AdminPayment } from "@/lib/stores/payments-store";

export interface Todo {
  count: number;
  detail: string;
}

/** Cùng khoảng ngày với bảng "Buổi chờ duyệt" ở màn Lịch dạy học, để hai số khớp nhau. */
const PENDING_BACK_DAYS = 30;
const PENDING_AHEAD_DAYS = 60;

export async function loadRequestTodo(): Promise<Todo> {
  const { total } = await fetchCounts();
  if (total === 0) return { count: 0, detail: "" };
  // Danh sách xếp mới nhất trước: trang cuối, mỗi trang một yêu cầu, là yêu cầu cũ nhất.
  const { data } = await api.get<{ items: RequestItem[] }>("/admin/approvals", {
    params: { type: ALL_TYPES, status: "pending", limit: 1, page: total },
  });
  const oldest = data.items[0];
  return { count: total, detail: oldest ? `Cũ nhất từ ${timeText(oldest.createdAt)}` : "" };
}

export async function loadPendingSessionTodo(): Promise<Todo> {
  const now = new Date();
  const { data } = await api.get<ScheduleSession[]>("/sessions/schedule", {
    params: {
      startDate: addDays(now, -PENDING_BACK_DAYS).toISOString(),
      endDate: addDays(now, PENDING_AHEAD_DAYS).toISOString(),
      status: "pending",
    },
  });
  return { count: Array.isArray(data) ? data.length : 0, detail: "Do giáo viên tạo hoặc dời giờ" };
}

export async function loadPendingCashTodo(): Promise<Todo> {
  const { data } = await api.get<AdminPayment[]>("/payments/cash/pending");
  const total = data.reduce((sum, payment) => sum + payment.amount, 0);
  return { count: data.length, detail: `Tổng ${shortMoney(total, "triệu")}` };
}

export async function loadOverdueTodo(): Promise<Todo> {
  const { data } = await api.get<{ overdueRequestCount: number; overdueAmount: number }>(
    "/payment-requests/class/summary",
  );
  return {
    count: data.overdueRequestCount,
    detail: `Tổng ${shortMoney(data.overdueAmount, "triệu")}`,
  };
}
