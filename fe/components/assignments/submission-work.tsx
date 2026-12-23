"use client";

import { useState } from "react";
import { FileText, Loader2 } from "lucide-react";
import type { Submission } from "@/lib/services/teacher-assignment.service";
import {
  formatFileSize,
  openSubmissionFile,
  submissionFileLabel,
} from "@/lib/services/submission-files";

/** Danh sách file của bài nộp (cả bài cũ chỉ có fileUrl). */
export function filesOf(s: Pick<Submission, "fileUrl" | "fileUrls">): string[] {
  if (Array.isArray(s.fileUrls) && s.fileUrls.length > 0) return s.fileUrls;
  return s.fileUrl ? [s.fileUrl] : [];
}

/**
 * Bài làm của học sinh: nội dung chữ, các file, nhận xét đã cho.
 * File riêng tư được tải kèm token khi bấm.
 */
export function SubmissionWork({
  submission,
  compact = false,
}: {
  submission: Submission;
  compact?: boolean;
}) {
  const files = filesOf(submission);
  // Tên thật từ files[] (BE); thiếu thì tự đặt theo URL
  const infoByUrl = new Map((submission.files ?? []).map((f) => [f.fileUrl, f]));
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const studentSlug = (submission.studentId?.name || "hoc-sinh")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();

  const open = async (url: string, index: number) => {
    setError(null);
    setOpening(url);
    try {
      await openSubmissionFile(url, `bai-nop_${studentSlug}_${index + 1}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không mở được file");
    } finally {
      setOpening(null);
    }
  };

  const content = submission.content?.trim();
  const longContent = !!content && content.length > 240;

  return (
    <div className={compact ? "space-y-1.5" : "space-y-2"}>
      {content && (
        <div className="rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-800">
          <p className="whitespace-pre-wrap wrap-break-word">
            {longContent && !expanded ? `${content.slice(0, 240)}…` : content}
          </p>
          {longContent && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="mt-1 text-xs font-medium text-blue-600 hover:underline"
            >
              {expanded ? "Thu gọn" : "Xem toàn bộ bài làm"}
            </button>
          )}
        </div>
      )}

      {files.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {files.map((url, i) => {
            const info = infoByUrl.get(url);
            const name = info?.fileName || submissionFileLabel(url, i);
            const size = formatFileSize(info?.size);
            return (
              <button
                key={url}
                type="button"
                onClick={() => open(url, i)}
                disabled={opening !== null}
                className="inline-flex items-center gap-1.5 rounded border border-gray-300 px-2.5 py-1 text-sm text-gray-700 hover:bg-gray-100 disabled:opacity-60"
                title={`Mở ${name}`}
              >
                {opening === url ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileText className="h-3.5 w-3.5" />
                )}
                <span className="max-w-55 truncate">{name}</span>
                {size && <span className="text-xs text-gray-400">{size}</span>}
              </button>
            );
          })}
        </div>
      ) : (
        !content && <p className="text-sm text-gray-400">Bài nộp không có nội dung</p>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}

      {submission.feedback && (
        <p className="text-sm text-gray-700">
          <span className="font-medium">Nhận xét: </span>
          <span className="whitespace-pre-wrap">{submission.feedback}</span>
        </p>
      )}
    </div>
  );
}
