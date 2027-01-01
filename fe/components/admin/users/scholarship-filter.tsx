import { GraduationCap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { setUrlFilter } from "@/lib/paging/url-query";
import { useGet } from "@/lib/paging/use-get";
import type { ScholarshipSettings } from "@/lib/scholarships/api";

interface ScholarshipFilterProps {
  hasScholarship: string;
  typeId: string;
}

const SELECT =
  "nice-select min-h-10 max-w-full rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60";

/** Lọc học sinh ở Tài khoản theo học bổng và loại. Loại lấy từ màn Học bổng, gồm cả loại trung tâm tự đặt. */
export default function ScholarshipFilter({ hasScholarship, typeId }: ScholarshipFilterProps) {
  const { data, error, retry } = useGet<ScholarshipSettings>("/scholarships/settings", {});
  const types = data?.types ?? [];
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-gray-50 p-3">
      <label className="flex min-w-0 items-center gap-2 text-sm font-medium text-gray-700">
        <Icon icon={GraduationCap} />
        Học bổng:
        <select
          aria-label="Lọc theo học bổng"
          value={hasScholarship}
          onChange={(e) =>
            setUrlFilter({
              hasScholarship: e.target.value,
              ...(e.target.value === "false" && { scholarshipTypeId: "" }),
            })
          }
          className={SELECT}
        >
          <option value="">Tất cả</option>
          <option value="true">Có học bổng</option>
          <option value="false">Không học bổng</option>
        </select>
      </label>
      <label className="flex min-w-0 items-center gap-2 text-sm font-medium text-gray-700">
        Loại:
        <select
          aria-label="Lọc theo loại học bổng"
          value={typeId}
          onChange={(e) => setUrlFilter({ scholarshipTypeId: e.target.value })}
          disabled={hasScholarship === "false"}
          className={`min-w-0 ${SELECT}`}
        >
          <option value="">Tất cả loại</option>
          {types.map(({ _id, name, active }) => (
            <option key={_id} value={_id}>
              {active ? name : `${name} (đã tắt)`}
            </option>
          ))}
          {/* Đường dẫn cũ trỏ tới loại chưa tải được hoặc đã xóa: vẫn cho thấy là đang lọc */}
          {typeId && !types.some(({ _id }) => _id === typeId) && <option value={typeId}>Loại đang chọn</option>}
        </select>
      </label>
      {(hasScholarship || typeId) && (
        <Button
          variant="outline"
          className="min-h-10"
          onClick={() => setUrlFilter({ hasScholarship: "", scholarshipTypeId: "" })}
        >
          Xóa lọc
        </Button>
      )}
      {error && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-700">
          Chưa tải được các loại học bổng.
          <Button variant="outline" className="min-h-10" onClick={retry}>
            Thử lại
          </Button>
        </p>
      )}
    </div>
  );
}
