import { useCallback, useEffect, useState } from "react";
import { logWarn } from "@/lib/log";

export interface Loaded<T> {
  /** null khi chưa tải xong. */
  data: T | null;
  failed: boolean;
  retry: () => void;
}

/** Tải một phần của màn Tổng quan khi mở màn. `load` phải là hàm cố định, khai báo ngoài component. */
export function useLoad<T>(load: () => Promise<T>): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let ignore = false;
    load().then(
      (result) => {
        if (!ignore) setData(result);
      },
      (err: unknown) => {
        logWarn("Không tải được dữ liệu Tổng quan:", err);
        if (!ignore) setFailed(true);
      },
    );
    return () => {
      ignore = true;
    };
  }, [load, attempt]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  return { data, failed, retry };
}
