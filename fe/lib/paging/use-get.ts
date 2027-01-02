import { useCallback, useEffect, useState } from "react";
import api, { apiErrorCode, isMissingRoute } from "@/lib/api";
import { errorText } from "@/lib/approvals/requests";
import { logWarn } from "@/lib/log";

export type Query = Record<string, string | number | undefined>;

interface Answer<T> {
  /** Câu hỏi đã được trả lời; khác câu đang hỏi nghĩa là đang tải. */
  key: string;
  data: T | null;
  error: string | null;
  /** Server trả 404: thử lại cũng không có. */
  missing?: boolean;
  /** Máy chủ bản cũ, chưa có đường dẫn này. */
  noRoute?: boolean;
  /** Mã lỗi của máy chủ, vd. "LEAVE_DATE_INVALID". */
  code?: string;
}

const MSG_LOAD = "Chưa tải được danh sách. Vui lòng thử lại.";
const always = () => true;

/**
 * GET theo bộ lọc. Đang tải theo bộ lọc mới thì vẫn giữ kết quả cũ để màn hình không nhảy.
 * Đổi `version` (vừa thêm, sửa, xoá) thì hỏi lại đúng câu đang xem.
 * `accept` là hàm cố định khai báo ngoài component; trả false thì bỏ kết quả này.
 */
export function useGet<T>(path: string, query: Query, version = 0, accept: (data: T) => boolean = always) {
  const key = JSON.stringify(query);
  const [answer, setAnswer] = useState<Answer<T>>({ key: "", data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    api.get<T>(path, { params: JSON.parse(key), signal: request.signal }).then(
      ({ data }) => {
        if (!request.signal.aborted && accept(data)) setAnswer({ key, data, error: null });
      },
      (error: unknown) => {
        if (request.signal.aborted) return;
        logWarn(`Không tải được ${path}:`, error);
        const missing = (error as { response?: { status?: number } }).response?.status === 404;
        setAnswer((old) => ({
          key,
          data: old.data,
          error: errorText(error, MSG_LOAD),
          missing,
          noRoute: isMissingRoute(error),
          code: apiErrorCode(error),
        }));
      },
    );
    return () => request.abort();
  }, [path, key, version, attempt, accept]);

  const retry = useCallback(() => {
    setAnswer({ key: "", data: null, error: null });
    setAttempt((n) => n + 1);
  }, []);

  const loading = answer.key !== key;
  return {
    data: answer.data,
    error: loading ? null : answer.error,
    missing: !loading && !!answer.missing,
    noRoute: !loading && !!answer.noRoute,
    code: loading ? undefined : answer.code,
    loading,
    retry,
  };
}
