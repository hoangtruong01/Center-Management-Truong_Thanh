import Link from "next/link";
import { pathOf } from "@/lib/navigation";
import type { Branch } from "@/lib/stores/branches-store";

export type BranchChoice = Pick<Branch, "_id" | "name"> & Partial<Pick<Branch, "status">>;

export const isPaused = ({ status }: Partial<Pick<Branch, "status">>) => status === "inactive";

interface BranchOptionsProps {
  branches: BranchChoice[];
  /** Cơ sở đã lưu của dữ liệu đang sửa: tạm ngưng thì vẫn hiện, để lưu lại không bị mất. */
  savedId?: string;
}

/** Các dòng chọn cơ sở cho dữ liệu mới, không có cơ sở tạm ngưng. Bộ lọc và báo cáo không dùng. */
export function BranchOptions({ branches, savedId }: BranchOptionsProps) {
  return branches
    .filter((branch) => !isPaused(branch) || branch._id === savedId)
    .map((branch) => (
      <option key={branch._id} value={branch._id}>
        {isPaused(branch) ? `${branch.name} (tạm ngưng)` : branch.name}
      </option>
    ));
}

/** Câu báo khi không còn cơ sở nào để chọn, kèm đường tới mục Cơ sở. */
export function AllPausedNote({ branches, onLeave }: { branches: BranchChoice[]; onLeave?: () => void }) {
  if (branches.length === 0 || !branches.every(isPaused)) return null;
  return (
    <p role="status" className="mt-1.5 text-[13px] text-amber-800">
      Tất cả cơ sở đang tạm ngưng. <ReopenLink onLeave={onLeave} />
    </p>
  );
}

export function ReopenLink({ onLeave }: { onLeave?: () => void }) {
  return (
    <Link href={pathOf("admin", "branches")} onClick={onLeave} className="font-semibold text-blue-700 underline">
      Mở lại ở mục Cơ sở
    </Link>
  );
}
