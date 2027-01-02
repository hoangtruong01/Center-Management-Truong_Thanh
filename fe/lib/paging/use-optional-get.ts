import { useEffect, useState } from "react";
import api from "@/lib/api";
import { logWarn } from "@/lib/log";

/**
 * GET cho con số phụ, vd. số người sẽ nhận thông báo. `url` null thì chưa hỏi.
 * Không tải được chỉ trả `failed`: nơi gọi ẩn con số, không chặn việc đang làm.
 */
export function useOptionalGet<T>(url: string | null) {
  const [answer, setAnswer] = useState<{ url: string; data: T | null } | null>(null);

  useEffect(() => {
    if (!url) return;
    const request = new AbortController();
    api.get<T>(url, { signal: request.signal }).then(
      ({ data }) => {
        if (!request.signal.aborted) setAnswer({ url, data });
      },
      (error: unknown) => {
        if (request.signal.aborted) return;
        logWarn(`Không tải được ${url}:`, error);
        setAnswer({ url, data: null });
      },
    );
    return () => request.abort();
  }, [url]);

  const isCurrent = !!url && answer?.url === url;
  return {
    data: isCurrent ? answer.data : null,
    failed: isCurrent && !answer.data,
    loading: !!url && !isCurrent,
  };
}
