"use client";

import { useEffect, useState } from "react";
import ArchivedList from "@/components/admin/archive/archived-list";
import type { ArchivableKind } from "@/lib/services/archive.service";
import { useArchivedStore } from "@/lib/stores/archived-store";
import { cn } from "@/lib/utils";

interface ArchiveViewProps {
  kind: ArchivableKind;
  /** Tải lại danh sách đang hoạt động sau khi khôi phục. */
  onRestored?: () => void;
  /** Màn "Đang hoạt động". Bị gỡ khi xem mục đã lưu trữ, nên quay lại là dữ liệu mới. */
  children: React.ReactNode;
}

/** Bộ lọc "Đang hoạt động / Đã lưu trữ" dùng chung cho tài khoản, lớp học và buổi học (DAT-03). */
export default function ArchiveView({ kind, onRestored, children }: ArchiveViewProps) {
  const [showArchived, setShowArchived] = useState(false);
  const [q, setQ] = useState("");
  const count = useArchivedStore((s) => s.items[kind]?.length);
  const load = useArchivedStore((s) => s.load);

  // Tải ngay từ đầu để có số lượng trên nút, và tải lại mỗi lần mở danh sách.
  useEffect(() => {
    void load(kind);
  }, [kind, load, showArchived]);

  const show = (archived: boolean) => {
    setShowArchived(archived);
    setQ("");
  };

  return (
    <div>
      <div className="flex flex-wrap gap-2.5">
        <div
          role="group"
          aria-label="Trạng thái"
          className="flex w-full overflow-hidden rounded-lg border border-gray-300 bg-white sm:w-auto"
        >
          {[false, true].map((archived) => (
            <button
              key={String(archived)}
              type="button"
              aria-pressed={showArchived === archived}
              onClick={() => showArchived !== archived && show(archived)}
              className={cn(
                "min-h-10 flex-1 whitespace-nowrap px-3.5 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500",
                showArchived === archived
                  ? "bg-blue-50 font-bold text-blue-700"
                  : "text-gray-900 hover:bg-gray-50",
              )}
            >
              {archived ? `Đã lưu trữ${count === undefined ? "" : ` (${count})`}` : "Đang hoạt động"}
            </button>
          ))}
        </div>
        {showArchived && (
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Tìm theo tên hoặc mã"
            placeholder="Tìm theo tên hoặc mã"
            className="min-h-10 min-w-45 flex-1 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        )}
      </div>
      {showArchived ? <ArchivedList kind={kind} q={q} onRestored={onRestored} /> : children}
    </div>
  );
}
