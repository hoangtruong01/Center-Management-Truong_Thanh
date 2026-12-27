"use client";

import { useEffect } from "react";
import { useRequestsStore } from "@/lib/stores/requests-store";

/** Nhãn tab "Yêu cầu" kèm tổng việc đang chờ. */
export default function RequestsTabLabel() {
  const total = useRequestsStore((s) => s.counts?.total ?? 0);
  const loadCounts = useRequestsStore((s) => s.loadCounts);

  useEffect(() => {
    void loadCounts();
  }, [loadCounts]);

  return (
    <span className="inline-flex items-center gap-2">
      📥 Yêu cầu
      {total > 0 && (
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white">
          {total > 99 ? "99+" : total}
          <span className="sr-only"> việc chờ</span>
        </span>
      )}
    </span>
  );
}
