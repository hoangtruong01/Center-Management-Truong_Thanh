"use client";

import { useEffect, useRef, type RefObject } from "react";

interface LoadMoreProps {
  /** Khung cuộn chứa danh sách. */
  scrollRef: RefObject<HTMLElement | null>;
  loading: boolean;
  /** Có lỗi thì không tự tải nữa, chờ người dùng bấm "Thử lại". */
  error: string | null;
  /** Hàm giữ nguyên giữa các lần vẽ (useCallback hoặc action của store). */
  onLoad: () => void;
}

/** Đặt ở phía còn mục chưa tải của danh sách: cuộn gần tới thì tự tải trang kế tiếp. */
export default function LoadMore({ scrollRef, loading, error, onLoad }: LoadMoreProps) {
  const ref = useRef<HTMLDivElement>(null);

  // Tải xong thì theo dõi lại từ đầu: danh sách còn ngắn, dòng này vẫn hiện thì tải tiếp.
  useEffect(() => {
    if (!ref.current || loading || error) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoad();
      },
      { root: scrollRef.current, rootMargin: "100px 0px" },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [scrollRef, loading, error, onLoad]);

  return (
    <div
      ref={ref}
      className="flex min-h-20 flex-col items-center justify-center gap-2 p-4 text-center text-sm"
    >
      {error ? (
        <>
          <p role="alert" className="text-red-600">
            {error}
          </p>
          <button
            type="button"
            onClick={onLoad}
            className="rounded px-2 py-1 font-medium text-blue-600 transition-colors hover:text-blue-800"
          >
            Thử lại
          </button>
        </>
      ) : (
        loading && (
          <div role="status" className="flex flex-col items-center gap-2 text-gray-500">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
            Đang tải...
          </div>
        )
      )}
    </div>
  );
}
