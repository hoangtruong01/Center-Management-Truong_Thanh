import { useEffect } from "react";
import { create } from "zustand";
import api from "@/lib/api";
import { logWarn } from "@/lib/log";
import type { Page } from "@/lib/paging/use-paged-list";

/** Số lớp có khoản thu vượt trần học bổng đang chờ duyệt: trên menu và trên tab. */
const useOverCap = create(() => ({ count: 0 }));

export async function loadOverCapCount() {
  try {
    const { data } = await api.get<Page<unknown>>("/payment-requests/class", {
      params: { page: 1, limit: 1, status: "pending_exception" },
    });
    useOverCap.setState({ count: data.total });
  } catch (error) {
    // Chỉ là số trên menu: giữ số cũ, lỗi thật hiện ở danh sách.
    logWarn("Không tải được số lớp vượt trần học bổng:", error);
  }
}

export const useOverCapCount = () => useOverCap((s) => s.count);

/** Gọi một lần ở khung của admin. */
export function useOverCapBadge(): number {
  useEffect(() => {
    void loadOverCapCount();
  }, []);
  return useOverCapCount();
}
