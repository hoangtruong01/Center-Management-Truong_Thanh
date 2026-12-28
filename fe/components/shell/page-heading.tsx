"use client";

import { createContext, useContext, useLayoutEffect } from "react";

/** AppShell nhận chữ thay cho tên mục ở đầu trang; null là dùng lại tên mục. */
export const PageHeadingContext = createContext<(text: string | null) => void>(() => {});

/** Đổi tiêu đề đầu trang khi mục này đang mở, vd. câu chào ở Tổng quan. Tên thẻ trình duyệt không đổi. */
export default function PageHeading({ text }: { text: string }) {
  const setHeading = useContext(PageHeadingContext);

  useLayoutEffect(() => {
    setHeading(text);
    return () => setHeading(null);
  }, [setHeading, text]);

  return null;
}
