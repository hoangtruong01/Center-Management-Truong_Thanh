import { useEffect } from "react";
import { useBranchesStore } from "@/lib/stores/branches-store";
import { useClassesStore } from "@/lib/stores/classes-store";
import { useRequestsStore } from "@/lib/stores/requests-store";

/** Lọc đơn xin nghỉ theo cơ sở và lớp. Đổi cơ sở thì bỏ lớp đang chọn. */
export default function LeaveFilters({ className }: { className: string }) {
  const { filter, load } = useRequestsStore();
  const { branches, fetchBranches } = useBranchesStore();
  const { classes, fetchClasses } = useClassesStore();
  const shown = filter.branchId ? classes.filter((c) => (c.branch?._id ?? c.branchId) === filter.branchId) : classes;

  useEffect(() => {
    void fetchBranches();
    void fetchClasses();
  }, [fetchBranches, fetchClasses]);

  return (
    <div className="mb-2.5 flex gap-2">
      <select
        aria-label="Lọc theo cơ sở"
        value={filter.branchId}
        onChange={(e) => load({ branchId: e.target.value, classId: "" })}
        className={className}
      >
        <option value="">Tất cả cơ sở</option>
        {branches.map(({ _id, name }) => (
          <option key={_id} value={_id}>
            {name}
          </option>
        ))}
      </select>
      <select
        aria-label="Lọc theo lớp"
        value={filter.classId}
        onChange={(e) => load({ classId: e.target.value })}
        className={className}
      >
        <option value="">Tất cả lớp</option>
        {shown.map(({ _id, name }) => (
          <option key={_id} value={_id}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}
