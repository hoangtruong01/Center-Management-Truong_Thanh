import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Khung xám giữ chỗ. Bọc trong SkeletonRegion để trình đọc màn hình biết đang tải gì. */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn("block animate-pulse rounded-md bg-gray-200", className)} />;
}

export function SkeletonRegion({
  label,
  className,
  children,
}: {
  /** Đọc cho người dùng trình đọc màn hình, vd. "Đang tải lịch...". */
  label: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div role="status" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
