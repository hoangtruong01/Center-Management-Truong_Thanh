"use client";

import { useEffect, useRef, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type ContactFieldProps = ComponentProps<typeof Input> & {
  id: string;
  /** Câu báo ngay dưới ô. */
  error?: string | null;
  /** Có giá trị mới: server vừa từ chối ô này, đưa con trỏ về ô và đọc to câu báo. */
  focusOn?: unknown;
};

/** Ô nhập có câu báo lỗi ngay bên dưới, dùng cho email và số điện thoại của tài khoản. */
export default function ContactField({ id, error, focusOn, className, ...props }: ContactFieldProps) {
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusOn) boxRef.current?.querySelector("input")?.focus();
  }, [focusOn]);

  return (
    <div ref={boxRef} className="space-y-1">
      <Input
        id={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn("rounded-xl", error ? "border-red-500" : "border-gray-200", className)}
        {...props}
      />
      {error && (
        <p id={`${id}-error`} role={focusOn ? "alert" : undefined} className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
