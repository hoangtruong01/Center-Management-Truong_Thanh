import { useEffect } from "react";
import { useRequestsStore } from "@/lib/stores/requests-store";

/** Tổng yêu cầu đang chờ, cho số trên menu. */
export function useRequestCount(): number {
  const total = useRequestsStore((s) => s.counts?.total ?? 0);
  const loadCounts = useRequestsStore((s) => s.loadCounts);

  useEffect(() => {
    void loadCounts();
  }, [loadCounts]);

  return total;
}
