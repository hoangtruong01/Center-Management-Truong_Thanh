import { cn } from "@/lib/utils";

interface ChoiceButtonsProps<T extends string> {
  /** Tên của nhóm cho trình đọc màn hình. */
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  disabled?: boolean;
  onChange: (value: T) => void;
}

/** Hàng nút chọn một trong vài giá trị, tự xuống dòng trên điện thoại. */
export default function ChoiceButtons<T extends string>({
  label,
  options,
  value,
  disabled,
  onChange,
}: ChoiceButtonsProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className={cn(
            "min-h-10 rounded-lg border px-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 disabled:opacity-60",
            option.value === value
              ? "border-blue-600 bg-blue-50 text-blue-700"
              : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
