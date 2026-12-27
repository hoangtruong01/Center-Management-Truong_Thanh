"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { HOME } from "@/lib/navigation";
import { cn } from "@/lib/utils";

/** Mục đang mở, lấy từ đường dẫn: "/admin/classes" là "classes". */
export const useSection = () => usePathname().split("/")[2] || HOME;

/** Mở mục khác thì về đầu trang. Lần mở đầu để trình duyệt giữ chỗ khi tải lại. */
export function useScrollToTop() {
  const pathname = usePathname();
  const opened = useRef(pathname);

  useEffect(() => {
    if (opened.current === pathname) return;
    opened.current = pathname;
    window.scrollTo(0, 0);
  }, [pathname]);
}

/** Nội dung của một mục, chỉ dựng khi mục đó đang mở. Khung đã chừa lề trên. */
export function Section({
  name,
  className,
  children,
}: {
  name: string;
  className?: string;
  children: React.ReactNode;
}) {
  if (useSection() !== name) return null;
  return <div className={cn("[&>:first-child]:mt-0", className)}>{children}</div>;
}
