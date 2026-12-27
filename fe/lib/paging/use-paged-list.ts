import { useCallback, useEffect, useState } from "react";
import api from "@/lib/api";
import { errorText } from "@/lib/approvals/requests";
import { logWarn } from "@/lib/log";
import { replacePage } from "@/lib/paging/url-query";

/** Danh sách BE chia theo số trang (CLS-08): GET …?page=2&q=… trả về đúng dạng này. */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

type PageQuery = { page: number; limit?: number } & Record<string, string | number | undefined>;

interface Answer<T> {
  /** Câu hỏi đã được trả lời; khác câu đang hỏi nghĩa là đang tải. */
  key: string;
  data: Page<T> | null;
  error: string | null;
}

export type PagedResult<T> = ReturnType<typeof usePagedList<T>>;

const MSG_LOAD = "Chưa tải được danh sách. Vui lòng thử lại.";

/**
 * Một trang của danh sách. Đang tải trang khác thì vẫn giữ trang cũ để màn hình không nhảy.
 * Đổi `version` (vừa thêm, sửa, xoá) thì tải lại đúng trang đang xem.
 */
export function usePagedList<T>(path: string, query: PageQuery, version = 0) {
  const key = JSON.stringify(query);
  const [answer, setAnswer] = useState<Answer<T>>({ key: "", data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    api.get<Page<T>>(path, { params: JSON.parse(key), signal: request.signal }).then(
      ({ data }) => {
        if (request.signal.aborted) return;
        // Trang này không còn (vừa bỏ mục cuối cùng, đường dẫn cũ): về trang cuối.
        if (data.page > 1 && data.items.length === 0) {
          replacePage(Math.ceil(data.total / data.limit));
        } else {
          setAnswer({ key, data, error: null });
        }
      },
      (error: unknown) => {
        if (request.signal.aborted) return;
        logWarn("Không tải được danh sách:", error);
        setAnswer((old) => ({ key, data: old.data, error: errorText(error, MSG_LOAD) }));
      },
    );
    return () => request.abort();
  }, [path, key, version, attempt]);

  const retry = useCallback(() => {
    setAnswer({ key: "", data: null, error: null });
    setAttempt((n) => n + 1);
  }, []);

  const loading = answer.key !== key;
  return { data: answer.data, error: loading ? null : answer.error, loading, retry };
}
