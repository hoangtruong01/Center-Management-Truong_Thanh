"use client";

/**
 * Một dòng file (đề bài hoặc bài đã nộp).
 * - Ảnh: bấm "Xem" để hiện ngay dưới dòng; bấm vào ảnh để phóng to/thu nhỏ tại chỗ.
 * - PDF: mở tab mới bằng trình xem của trình duyệt.
 * - Loại khác: tải về máy.
 */
import { useEffect, useState } from "react";
import { FileImage, FileText, Paperclip } from "lucide-react";
import { InlineIcon } from "@/components/ui/icon";
import { notify } from "@/lib/notify";
import {
  formatFileSize,
  loadSubmissionFileUrl,
  openSubmissionFile,
  submissionFileKind,
} from "@/lib/services/submission-files";

interface Props {
  url: string;
  fileName: string;
  size?: number | null;
  mimeType?: string | null;
}

export default function FileItem({ url, fileName, size, mimeType }: Props) {
  const kind = submissionFileKind(url, mimeType, fileName);
  const [preview, setPreview] = useState<{ src: string; revoke: () => void } | null>(null);
  const [loading, setLoading] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  // Thu hồi object URL khi đóng xem trước hoặc rời màn.
  useEffect(() => () => preview?.revoke(), [preview]);

  const sizeLabel = formatFileSize(size);
  const icon = kind === "image" ? FileImage : kind === "pdf" ? FileText : Paperclip;

  const handleAction = async () => {
    if (kind === "image") {
      if (preview) {
        setPreview(null);
        setZoomed(false);
        return;
      }
      setLoading(true);
      try {
        setPreview(await loadSubmissionFileUrl(url));
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Không mở được ảnh");
      } finally {
        setLoading(false);
      }
      return;
    }
    try {
      await openSubmissionFile(url, fileName.replace(/\.[^.]+$/, ""));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Không mở được file");
    }
  };

  const actionLabel =
    kind === "image" ? (preview ? "Ẩn" : loading ? "Đang tải…" : "Xem") : kind === "pdf" ? "Mở" : "Tải về";

  return (
    <div className="rounded-lg bg-gray-50 px-3 py-2">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-sm text-gray-800" title={fileName}>
          <InlineIcon icon={icon} />
          {fileName}
          {sizeLabel && <span className="text-gray-500"> · {sizeLabel}</span>}
        </span>
        <button
          type="button"
          onClick={handleAction}
          disabled={loading}
          className="shrink-0 rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-60"
        >
          {actionLabel}
        </button>
      </div>
      {preview && (
        <button
          type="button"
          onClick={() => setZoomed((z) => !z)}
          className="mt-2 block w-full cursor-zoom-in text-left"
          aria-label={zoomed ? "Thu nhỏ ảnh" : "Phóng to ảnh"}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- object URL riêng tư, không qua next/image */}
          <img
            src={preview.src}
            alt={fileName}
            className={`rounded-md border border-gray-200 bg-white object-contain transition-all ${
              zoomed ? "max-h-none w-full cursor-zoom-out" : "max-h-64"
            }`}
          />
        </button>
      )}
    </div>
  );
}
