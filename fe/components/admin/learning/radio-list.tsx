import { useId } from "react";
import { cn } from "@/lib/utils";

interface RadioListProps<T extends string> {
  label: string;
  options: ReadonlyArray<{ value: T; label: string; detail: string }>;
  value: T;
  disabled?: boolean;
  onChange: (value: T) => void;
}

/** Nhóm lựa chọn xếp dọc, mỗi dòng có câu giải thích. */
export default function RadioList<T extends string>({ label, options, value, disabled, onChange }: RadioListProps<T>) {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="mb-1.5 text-sm font-medium text-gray-700">{label}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className={cn(
            "flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-2.5 focus-within:ring-2 focus-within:ring-blue-500",
            option.value === value ? "border-blue-600 bg-blue-50" : "border-gray-300 bg-white hover:bg-gray-50",
          )}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            className="mt-1 h-4 w-4 shrink-0 accent-blue-600 outline-none"
          />
          <span className="min-w-0 text-sm">
            <span className="block font-semibold text-gray-900">{option.label}</span>
            <span className="block text-gray-600">{option.detail}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
