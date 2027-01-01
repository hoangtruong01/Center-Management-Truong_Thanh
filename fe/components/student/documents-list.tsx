"use client";

import { useState } from "react";
import { FolderOpen, Globe, Lock } from "lucide-react";
import { documentExt, FileTile } from "@/components/documents/file-tile";
import { OverviewLoading, Tag } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Icon, IconTile } from "@/components/ui/icon";
import type { Document } from "@/lib/stores/documents-store";
import { cn } from "@/lib/utils";

interface DocumentsListProps {
  documents: Document[];
  isLoading: boolean;
  onDownload: (doc: Document) => void;
  downloadingId: string | null;
}

const FILTERS = [
  { key: "all", label: "Tất cả", icon: null },
  { key: "class", label: "Lớp học", icon: Lock },
  { key: "community", label: "Cộng đồng", icon: Globe },
] as const;

type Filter = (typeof FILTERS)[number]["key"];

/** Tài liệu giáo viên chia sẻ, lọc theo lớp học hoặc cộng đồng. */
export default function DocumentsList({ documents, isLoading, onDownload, downloadingId }: DocumentsListProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const of = (key: Filter) => (key === "all" ? documents : documents.filter((doc) => doc.visibility === key));
  const shown = of(filter);

  return (
    <>
      <div role="group" aria-label="Lọc tài liệu" className="flex flex-wrap gap-1.5 px-4 py-4">
        {FILTERS.map(({ key, label, icon }) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
              filter === key
                ? "border-blue-600 bg-blue-50 font-bold text-blue-700"
                : "border-gray-200 bg-white text-gray-900 hover:bg-gray-50",
            )}
          >
            {icon && <Icon icon={icon} className="h-4 w-4" />}
            {label} ({of(key).length})
          </button>
        ))}
      </div>

      {isLoading ? (
        <OverviewLoading>Đang tải tài liệu...</OverviewLoading>
      ) : shown.length === 0 ? (
        <div className="flex flex-col items-center gap-2 border-t border-gray-200 px-4 py-10 text-center text-sm text-gray-600">
          <IconTile icon={FolderOpen} />
          {documents.length === 0 ? (
            <>
              <p className="font-bold text-gray-900">Chưa có tài liệu nào</p>
              <p>Giáo viên của bạn chưa chia sẻ tài liệu</p>
            </>
          ) : (
            <p className="font-bold text-gray-900">
              Mục {FILTERS.find(({ key }) => key === filter)?.label} chưa có tài liệu
            </p>
          )}
        </div>
      ) : (
        <ul>
          {shown.map((doc) => (
            <DocumentRow
              key={doc._id}
              doc={doc}
              downloading={downloadingId === doc._id}
              onDownload={() => onDownload(doc)}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function DocumentRow({
  doc,
  downloading,
  onDownload,
}: {
  doc: Document;
  downloading: boolean;
  onDownload: () => void;
}) {
  const ext = documentExt(doc);
  const facts = [
    ext.toUpperCase(),
    doc.ownerTeacherId?.name || "Giáo viên",
    new Date(doc.createdAt).toLocaleDateString("vi-VN"),
    `${doc.downloadCount} lượt tải`,
  ].filter(Boolean);
  return (
    <li className="flex flex-wrap items-center gap-3 border-t border-gray-200 px-4 py-3">
      <FileTile ext={ext} />
      <div className="min-w-0 flex-1 basis-48">
        <p className="wrap-break-word font-bold text-gray-900">{doc.title}</p>
        <p className="wrap-break-word text-[13px] text-gray-600">{facts.join(" · ")}</p>
        {doc.description && <p className="wrap-break-word text-[13px] text-gray-600">{doc.description}</p>}
        {!!doc.classIds?.length && (
          <p className="wrap-break-word text-[13px] text-gray-600">
            Lớp: {doc.classIds.map(({ name }) => name).join(", ")}
          </p>
        )}
        {doc.visibility === "community" && (
          <p className="mt-1 flex">
            <Tag tone="violet">Cộng đồng</Tag>
          </p>
        )}
      </div>
      <Button
        variant="outline"
        className="min-h-10"
        disabled={downloading}
        aria-label={`Tải xuống: ${doc.title}`}
        onClick={onDownload}
      >
        {downloading ? "Đang tải..." : "Tải xuống"}
      </Button>
    </li>
  );
}

/** Mở từ nút Tài liệu ở Lịch học. */
export function DocumentsDialog({ onClose, ...list }: DocumentsListProps & { onClose: () => void }) {
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-2xl px-0 pb-0">
        <DialogHeader className="px-4 pr-12 text-left">
          <DialogTitle>Tài liệu học tập</DialogTitle>
          <DialogDescription>Tài liệu từ giáo viên của bạn</DialogDescription>
        </DialogHeader>
        <DocumentsList {...list} />
      </DialogContent>
    </Dialog>
  );
}
