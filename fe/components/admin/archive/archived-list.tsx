"use client";

import { useEffect, useRef, useState } from "react";
import RestoreDialog from "@/components/admin/archive/restore-dialog";
import { Button } from "@/components/ui/button";
import { vnDate, type ArchivedItem } from "@/lib/archived-items";
import type { ArchivableKind } from "@/lib/services/archive.service";
import { useArchivedStore } from "@/lib/stores/archived-store";
import { plain } from "@/lib/text";

interface ArchivedListProps {
  kind: ArchivableKind;
  q: string;
  onRestored?: () => void;
}

/** Mục đã lưu trữ: chỉ xem và khôi phục, không sửa. */
export default function ArchivedList({ kind, q, onRestored }: ArchivedListProps) {
  const items = useArchivedStore((s) => s.items[kind]);
  const error = useArchivedStore((s) => s.errors[kind]);
  const { load, remove } = useArchivedStore.getState();
  const [restoring, setRestoring] = useState<ArchivedItem | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const status = useRef<HTMLParagraphElement>(null);

  // Dòng vừa khôi phục đã biến mất cùng nút của nó: đưa bàn phím về câu báo kết quả.
  useEffect(() => {
    if (message) status.current?.focus();
  }, [message]);

  const open = (item: ArchivedItem) => {
    setMessage(null);
    setRestoring(item);
  };

  const done = (text: string) => {
    if (restoring) remove(kind, restoring._id);
    setRestoring(null);
    setMessage(text);
    onRestored?.();
  };

  const text = plain(q);
  const found = items?.filter((item) => item.searchText.includes(text));

  return (
    <div className="mt-3 space-y-3 text-sm">
      {message && (
        <p
          ref={status}
          role="status"
          tabIndex={-1}
          className="rounded-lg bg-green-50 px-3.5 py-2.5 text-green-800 focus:outline-none"
        >
          {message}
        </p>
      )}

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-red-50 px-3.5 py-2.5 text-red-700">
          <p className="flex-1 basis-52">{error}</p>
          <Button type="button" variant="outline" className="min-h-10 bg-white" onClick={() => void load(kind)}>
            Thử lại
          </Button>
        </div>
      )}

      {!found && !error && (
        <p role="status" className="py-11 text-center text-gray-600">
          Đang tải...
        </p>
      )}

      {found && (
        <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
          {found.length === 0 && (
            <li className="px-5 py-11 text-center text-gray-600">
              {items?.length ? "Không có mục phù hợp" : "Chưa có mục nào được lưu trữ"}
            </li>
          )}
          {found.map((item) => (
            <li key={item._id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 basis-48">
                <p className="wrap-break-word font-bold text-gray-900">{item.name}</p>
                <p className="wrap-break-word text-[13px] text-gray-600">{item.detail}</p>
                <p className="wrap-break-word text-[13px] text-gray-900">
                  Lưu trữ ngày {vnDate(item.archivedAt)}
                  {item.reason && ` · ${item.reason}`}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                className="min-h-10"
                aria-label={`Khôi phục ${item.name}`}
                onClick={() => open(item)}
              >
                Khôi phục
              </Button>
            </li>
          ))}
        </ul>
      )}

      {restoring && (
        <RestoreDialog kind={kind} item={restoring} onDone={done} onClose={() => setRestoring(null)} />
      )}
    </div>
  );
}
