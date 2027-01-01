import { useId, type ReactNode } from "react";
import { FIELD, LABEL } from "@/components/admin/scholarships/parts";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** Chừa chỗ cho hàng nút luôn nằm ở đáy hộp, để ô đang nhập không bị che. */
export const LEARNING_DIALOG = "scroll-pb-24";

/** Gắn vào ref của câu báo lỗi: vừa hiện ra thì cuộn tới, vì nút gửi có thể ở xa phía dưới. */
export const scrollToError = (message: HTMLElement | null) => message?.scrollIntoView({ block: "center" });

export function LearningHeader({ title, detail }: { title: string; detail: ReactNode }) {
  return (
    <DialogHeader className="pr-8 text-left">
      <DialogTitle className="wrap-break-word">{title}</DialogTitle>
      <DialogDescription className="wrap-break-word text-gray-600">{detail}</DialogDescription>
    </DialogHeader>
  );
}

/** Nút bấm luôn thấy được, kể cả khi hộp dài hơn màn hình điện thoại. */
export function LearningFooter({ children }: { children: ReactNode }) {
  return (
    <DialogFooter className="sticky -bottom-6 -mx-6 -mb-6 mt-5 border-t border-gray-200 bg-white px-6 py-3">
      {children}
    </DialogFooter>
  );
}

export function DateField({
  label,
  value,
  min,
  max,
  disabled,
  error,
  onChange,
}: {
  label: string;
  value: string;
  min?: string;
  max?: string;
  disabled: boolean;
  /** Câu báo ngay dưới ô; trống là không có lỗi. */
  error?: string;
  onChange: (value: string) => void;
}) {
  const errorId = useId();
  return (
    <div>
      <label className={LABEL}>
        {label}
        <input
          type="date"
          value={value}
          min={min}
          max={max}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className={cn(FIELD, "mt-1")}
          {...(error && { "aria-invalid": true, "aria-describedby": errorId })}
        />
      </label>
      {error && (
        <p ref={scrollToError} id={errorId} role="alert" className="mt-1.5 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
