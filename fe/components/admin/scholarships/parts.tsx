import { useCallback, useEffect, useRef, useState, type ReactNode, type TextareaHTMLAttributes } from "react";
import type { ScholarshipMode } from "@/lib/scholarships/api";
import { REASON_MAX } from "@/lib/scholarships/text";
import { cn } from "@/lib/utils";

export const FIELD =
  "min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-normal text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500";
export const LABEL = "block text-sm font-semibold text-gray-900";

const TONE = {
  green: "bg-green-100 text-green-800",
  amber: "bg-amber-100 text-amber-800",
  blue: "bg-blue-100 text-blue-800",
  gray: "bg-gray-200 text-gray-700",
};

export function Pill({ tone, children }: { tone: keyof typeof TONE; children: ReactNode }) {
  return (
    <span className={cn("inline-block rounded-md px-2 py-0.5 text-xs font-bold", TONE[tone])}>{children}</span>
  );
}

const NOTE = {
  info: "bg-blue-50 text-blue-900",
  ok: "bg-green-50 text-green-900",
  warn: "bg-amber-50 text-amber-900",
  error: "bg-red-50 text-red-700",
};

export function Note({
  tone,
  className,
  children,
}: {
  tone: keyof typeof NOTE;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("rounded-xl px-3.5 py-2.5 text-sm", NOTE[tone], className)}
    >
      {children}
    </div>
  );
}

/** Mỗi lần báo là một giá trị mới: bấm gửi lại mà vẫn lỗi cũ thì vẫn cuộn tới câu lỗi. */
export function useFormError() {
  const [error, setError] = useState({ text: "" });
  return [error, useCallback((text: string) => setError({ text }), [])] as const;
}

/** Lỗi ở đầu hộp nhập. Trên điện thoại nút gửi nằm cuối hộp, nên cuộn tới câu lỗi. */
export function FormError({ error, className }: { error: { text: string }; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  if (!error.text) return null;
  return (
    <div ref={box} className={cn("scroll-my-6", className)}>
      <Note tone="error">{error.text}</Note>
    </div>
  );
}

/** Mức giảm: số và đơn vị (% hoặc đồng). */
export function LevelField({
  label,
  mode,
  value,
  disabled,
  onChange,
}: {
  label: string;
  mode: ScholarshipMode;
  value: string;
  disabled?: boolean;
  onChange: (change: { mode?: ScholarshipMode; value?: string }) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <span aria-hidden className={LABEL}>
        {label}
      </span>
      <div className="mt-1 flex gap-1.5">
        <input
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          aria-label={mode === "percent" ? "Phần trăm" : "Số tiền"}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange({ value: e.target.value })}
          className={FIELD}
        />
        <select
          aria-label="Đơn vị"
          value={mode}
          disabled={disabled}
          onChange={(e) => onChange({ mode: e.target.value as ScholarshipMode })}
          className={cn(FIELD, "w-24 shrink-0")}
        >
          <option value="percent">%</option>
          <option value="amount">đồng</option>
        </select>
      </div>
    </div>
  );
}

/** Kỳ theo tháng. Trình duyệt không có ô chọn tháng thì gõ theo mẫu 2027-01. */
export function PeriodField({
  label,
  value,
  min,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  min?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label className={LABEL}>
      {label}
      <input
        type="month"
        placeholder="2027-01"
        value={value}
        min={min}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={cn(FIELD, "mt-1")}
      />
    </label>
  );
}

export function ReasonField({
  label,
  ...props
}: { label: string } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className">) {
  return (
    <label className={LABEL}>
      {label}
      <textarea rows={2} maxLength={REASON_MAX} {...props} className={cn(FIELD, "mt-1 min-h-16")} />
    </label>
  );
}
