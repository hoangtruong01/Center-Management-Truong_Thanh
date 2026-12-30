"use client";

import { FIELD, LABEL, LevelField } from "@/components/admin/scholarships/parts";
import { useGet } from "@/lib/paging/use-get";
import type { ScholarshipSettings } from "@/lib/scholarships/api";
import type { NewScholarship } from "@/lib/scholarships/new-account";
import { cn } from "@/lib/utils";

const NONE: NewScholarship = { typeId: "", mode: "percent", value: "" };

/** Phần học bổng của hộp thêm học sinh. `value` là null khi không cấp. */
export default function NewScholarshipFields({
  value,
  onChange,
}: {
  value: NewScholarship | null;
  onChange: (value: NewScholarship | null) => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border bg-gray-50 p-3">
      <label className="flex min-h-6 cursor-pointer items-center justify-between gap-3 text-sm font-medium text-gray-700">
        Học bổng
        <input
          type="checkbox"
          checked={value !== null}
          onChange={(e) => onChange(e.target.checked ? NONE : null)}
          className="h-5 w-5"
        />
      </label>
      {value && <Choice value={value} onChange={onChange} />}
    </div>
  );
}

function Choice({ value, onChange }: { value: NewScholarship; onChange: (value: NewScholarship) => void }) {
  const { data, error, retry } = useGet<ScholarshipSettings>("/scholarships/settings", {});
  const types = data?.types.filter((type) => type.active) ?? [];
  if (error) {
    return (
      <p role="alert" className="text-sm text-red-700">
        {error}{" "}
        <button type="button" onClick={retry} className="min-h-8 font-semibold underline">
          Thử lại
        </button>
      </p>
    );
  }
  return (
    <div className="space-y-3 border-t border-gray-200 pt-3">
      <label className={LABEL}>
        Loại
        <select
          value={value.typeId}
          onChange={(e) => {
            const type = types.find((t) => t._id === e.target.value);
            onChange(type ? { typeId: type._id, mode: type.defaultMode, value: String(type.defaultValue) } : NONE);
          }}
          className={cn(FIELD, "mt-1")}
        >
          <option value="">{data ? "Chọn loại học bổng" : "Đang tải..."}</option>
          {types.map((type) => (
            <option key={type._id} value={type._id}>
              {type.name}
            </option>
          ))}
        </select>
      </label>
      <LevelField
        label="Mức giảm"
        mode={value.mode}
        value={value.value}
        onChange={(change) => onChange({ ...value, ...change })}
      />
      <p className="text-xs text-gray-600">
        Giảm từ kỳ này, không thời hạn. Muốn đặt thời hạn thì cấp ở mục Học bổng.
      </p>
    </div>
  );
}
