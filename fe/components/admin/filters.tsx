import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { MAX_SEARCH } from "@/lib/paging/url-query";
import { cn } from "@/lib/utils";

/** Kiểu chung của ô chọn ở thanh lọc các màn quản trị. */
export const FILTER_SELECT =
  "nice-select min-h-10 max-w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

interface BranchFilterProps {
  branches: ReadonlyArray<{ _id: string; name: string }>;
  /** Chuỗi rỗng là tất cả cơ sở. */
  value: string;
  onChange: (branchId: string) => void;
}

export function BranchFilter({ branches, value, onChange }: BranchFilterProps) {
  return (
    <label className="flex min-w-0 items-center gap-2 text-sm font-medium text-gray-700">
      <span className="shrink-0">Cơ sở:</span>
      <select
        aria-label="Lọc theo cơ sở"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(FILTER_SELECT, "min-w-0")}
      >
        <option value="">Tất cả cơ sở</option>
        {branches.map(({ _id, name }) => (
          <option key={_id} value={_id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

interface SearchBoxProps {
  /** Tên ô cho trình đọc màn hình, nói rõ tìm theo những gì. */
  label: string;
  placeholder: string;
  value: string;
  onChange: (text: string) => void;
  className?: string;
}

export function SearchBox({ label, placeholder, value, onChange, className }: SearchBoxProps) {
  return (
    <div className={cn("relative min-w-50 flex-1", className)}>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500"
        aria-hidden
      />
      <Input
        type="text"
        placeholder={placeholder}
        aria-label={label}
        maxLength={MAX_SEARCH}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-10 w-full rounded-lg border-gray-300 pl-9 pr-10"
      />
      {value && (
        <button
          type="button"
          aria-label="Xóa ô tìm kiếm"
          onClick={() => onChange("")}
          className="absolute right-0 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-lg text-gray-500 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      )}
    </div>
  );
}
