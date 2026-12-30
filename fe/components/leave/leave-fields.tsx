import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const INPUT_RING = "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";
export const INPUT = cn(
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 aria-invalid:border-red-600",
  INPUT_RING,
);

/** Nhóm lựa chọn có tên và câu báo thiếu. */
export function Group({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: ReactNode;
}) {
  const errorId = useId();
  return (
    <fieldset aria-describedby={error ? errorId : undefined} data-invalid={error ? "" : undefined}>
      <legend className="mb-1.5 text-sm font-semibold text-gray-900">{label}</legend>
      {children}
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-red-700">
          {error}
        </p>
      )}
    </fieldset>
  );
}

const CHOICE = cn(
  "flex min-h-10 cursor-pointer items-center justify-center px-4 text-center text-sm font-semibold has-focus-visible:ring-2 has-focus-visible:ring-blue-500",
);
const LOOK = {
  /** Các nút tròn rời nhau. */
  chips: {
    group: "flex flex-wrap gap-2",
    item: "rounded-full border border-gray-300 text-gray-900 has-checked:border-blue-600 has-checked:bg-blue-50 has-checked:text-blue-700",
  },
  /** Hai cách chọn trên một thanh. */
  segments: {
    group: "grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1",
    item: "rounded-lg text-gray-700 has-checked:bg-white has-checked:text-gray-900 has-checked:shadow-sm",
  },
};

export function Choices<T extends string>({
  options,
  value,
  onChange,
  look = "chips",
}: {
  options: { key: T; label: string }[];
  value: T | null;
  onChange: (key: T) => void;
  look?: keyof typeof LOOK;
}) {
  const name = useId();
  return (
    <div className={LOOK[look].group}>
      {options.map(({ key, label }) => (
        <label key={key} className={cn(CHOICE, LOOK[look].item)}>
          <input
            type="radio"
            name={name}
            checked={key === value}
            onChange={() => onChange(key)}
            className="sr-only"
          />
          {label}
        </label>
      ))}
    </div>
  );
}

/** Ô ngày YYYY-MM-DD. Đang gõ dở hoặc ngoài khoảng thì chưa đổi, rời ô thì trả về ngày cũ. */
export function DayField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: string;
  min: string;
  max?: string;
  onChange: (day: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="block text-sm font-semibold text-gray-900">
      {label}
      <input
        type="date"
        value={draft ?? value}
        min={min}
        max={max}
        onChange={({ target: { value: day } }) => {
          const isReady = day >= min && (!max || day <= max) && day < "2100";
          setDraft(isReady ? null : day);
          if (isReady) onChange(day);
        }}
        onBlur={() => setDraft(null)}
        className={cn(INPUT, "mt-1.5 min-h-10 font-normal")}
      />
    </label>
  );
}
