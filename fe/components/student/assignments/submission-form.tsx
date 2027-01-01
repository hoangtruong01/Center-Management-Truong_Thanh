"use client";

/**
 * Form nộp bài: tải từng file lên trước (có tiến trình), nộp sau, giống luồng mobile.
 * - Kiểm định dạng, dung lượng, số file ở máy trước khi tải.
 * - Tải lỗi (mất mạng…): giữ file đã chọn, cho "Thử lại".
 * - Đổi bài, đổi tab hoặc tải lại trang: giữ nội dung và file đã tải (submission-draft.ts).
 * - Nút Nộp khoá khi còn file đang tải hoặc lỗi, hoặc chưa có nội dung lẫn file.
 */
import { useEffect, useRef, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { InlineIcon } from "@/components/ui/icon";
import { notify } from "@/lib/notify";
import { formatFileSize } from "@/lib/services/submission-files";
import type { SubmissionFileInfo } from "@/lib/services/submission-files";
import {
  SUBMISSION_CONTENT_MAX,
  SUBMISSION_FILE_ACCEPT,
  SUBMISSION_FILE_MAX_MB,
  SUBMISSION_MAX_FILES,
  type SentWork,
  checkSubmissionFile,
  studentAssignmentService,
  submissionErrorMessage,
} from "@/lib/services/student-assignment.service";
import { draftKey, readDraft, writeDraft } from "./submission-draft";

interface PickedFile {
  id: string;
  name: string;
  size: number | null;
  /** Không có khi khôi phục từ bản nháp (file đã nằm trên BE). */
  file?: File;
  status: "uploading" | "done" | "error";
  progress: number;
  error?: string;
  /** Lỗi do file không hợp lệ: không thử lại được, chỉ bỏ. */
  invalid?: boolean;
  info?: SubmissionFileInfo;
  controller?: AbortController;
}

interface Props {
  studentId: string;
  assignmentId: string;
  dueDate: string;
  /** `sent` không có khi bài đã được nộp từ nơi khác. */
  onSubmitted: (sent?: SentWork) => void;
}

let seq = 0;
const nextId = () => `f${Date.now()}-${seq++}`;

export default function SubmissionForm({ studentId, assignmentId, dueDate, onSubmitted }: Props) {
  const storageKey = draftKey(studentId, assignmentId);
  const [files, setFiles] = useState<PickedFile[]>(() =>
    readDraft(storageKey).files.map((info) => ({
      id: nextId(),
      name: info.fileName,
      size: info.size,
      status: "done",
      progress: 100,
      info,
    })),
  );
  const [content, setContent] = useState(() => readDraft(storageKey).content);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  /** Bấm đúp: lần hai tới trước khi nút kịp khoá. */
  const isSending = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef(files);
  useEffect(() => {
    filesRef.current = files;
    writeDraft(storageKey, {
      content,
      files: files.flatMap((f) => (f.status === "done" && f.info ? [f.info] : [])),
    });
  }, [files, content, storageKey]);

  // Rời màn khi đang tải: huỷ các lần tải dở.
  useEffect(
    () => () => filesRef.current.forEach((f) => f.controller?.abort()),
    [],
  );

  // Tính khi mở form; BE mới là nơi quyết định nộp muộn hay không.
  const [isLate] = useState(() => new Date(dueDate).getTime() < Date.now());
  const patch = (id: string, change: Partial<PickedFile>) =>
    setFiles((list) => list.map((f) => (f.id === id ? { ...f, ...change } : f)));

  const upload = async (item: PickedFile) => {
    if (!item.file) return;
    const controller = new AbortController();
    patch(item.id, { status: "uploading", progress: 0, error: undefined, controller });
    try {
      const info = await studentAssignmentService.uploadFile(
        assignmentId,
        item.file,
        (progress) => patch(item.id, { progress }),
        controller.signal,
      );
      patch(item.id, { status: "done", progress: 100, info, controller: undefined });
    } catch (err) {
      if (controller.signal.aborted) return;
      patch(item.id, {
        status: "error",
        controller: undefined,
        error: submissionErrorMessage(err, "Tải lỗi"),
      });
    }
  };

  const addFiles = (picked: FileList | File[]) => {
    const incoming = Array.from(picked);
    if (incoming.length === 0) return;
    const room = SUBMISSION_MAX_FILES - files.filter((f) => !f.invalid).length;
    if (incoming.length > room) {
      notify.warning(`Tối đa ${SUBMISSION_MAX_FILES} file cho một bài nộp.`);
    }
    const accepted: PickedFile[] = [];
    for (const file of incoming) {
      const problem = checkSubmissionFile(file);
      if (problem) {
        accepted.push({ id: nextId(), name: file.name, size: file.size, file, status: "error", progress: 0, error: problem, invalid: true });
      } else if (accepted.filter((f) => !f.invalid).length < room) {
        accepted.push({ id: nextId(), name: file.name, size: file.size, file, status: "uploading", progress: 0 });
      }
    }
    setFiles((list) => [...list, ...accepted]);
    accepted.filter((f) => !f.invalid).forEach((f) => void upload(f));
  };

  const removeFile = (item: PickedFile) => {
    item.controller?.abort();
    if (item.info) void studentAssignmentService.removeUploadedFile(item.info.fileUrl);
    setFiles((list) => list.filter((f) => f.id !== item.id));
  };

  const uploaded = files.filter((f) => f.status === "done" && f.info);
  const busy = files.some((f) => f.status === "uploading");
  const hasError = files.some((f) => f.status === "error");
  const empty = content.trim().length === 0 && uploaded.length === 0;
  const canSubmit = !busy && !hasError && !empty && !submitting;

  const submit = async () => {
    if (!canSubmit || isSending.current) return;
    isSending.current = true;
    setSubmitting(true);
    try {
      const sent = await studentAssignmentService.submit({
        assignmentId,
        content: content.trim() || undefined,
        fileUrls: uploaded.map((f) => f.info!.fileUrl),
      });
      // Form biến mất ngay sau đây nên xoá nháp tại chỗ.
      writeDraft(storageKey, { content: "", files: [] });
      onSubmitted(sent);
    } catch (err) {
      notify.error(submissionErrorMessage(err, "Không nộp được bài, vui lòng thử lại."));
      // Đã nộp từ nơi khác (mobile…): tải lại để hiện bài đã nộp.
      if ((err as { response?: { data?: { code?: string } } }).response?.data?.code === "ALREADY_SUBMITTED") {
        onSubmitted();
      }
    } finally {
      isSending.current = false;
      setSubmitting(false);
    }
  };

  const hint = busy
    ? "Đang tải file, chờ xong rồi nộp."
    : hasError
      ? "Bỏ hoặc tải lại file lỗi trước khi nộp."
      : empty
        ? "Cần có nội dung hoặc ít nhất một file."
        : null;

  return (
    <div className="space-y-3">
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
        className={`cursor-pointer rounded-xl border-2 border-dashed px-4 py-6 text-center text-sm transition-colors ${
          dragging ? "border-blue-500 bg-blue-50 text-blue-700" : "border-gray-200 text-gray-500 hover:border-blue-300"
        }`}
      >
        Kéo thả file vào đây hoặc <span className="font-medium text-blue-600 underline">chọn file</span>
        <p className="mt-1 text-xs text-gray-500">
          Tối đa {SUBMISSION_MAX_FILES} file, mỗi file ≤ {SUBMISSION_FILE_MAX_MB} MB · PDF, ảnh, Word, Excel,
          PowerPoint, TXT
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={SUBMISSION_FILE_ACCEPT}
          className="hidden"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {files.length > 0 && (
        <ul className="space-y-2">
          {files.map((f) => (
            <li key={f.id} className="rounded-lg bg-gray-50 px-3 py-2 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate text-gray-800" title={f.name}>
                  {f.name}
                  <span className="text-gray-500"> · {formatFileSize(f.size)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs">
                  {f.status === "uploading" && <span className="text-gray-500">{f.progress}%</span>}
                  {f.status === "done" && <span className="text-emerald-700">Đã tải ✓</span>}
                  {f.status === "error" && <span className="text-red-600">{f.error}</span>}
                  {f.status === "error" && !f.invalid && (
                    <button type="button" onClick={() => void upload(f)} className="font-medium text-blue-600 underline">
                      Thử lại
                    </button>
                  )}
                  <button type="button" onClick={() => removeFile(f)} className="text-gray-500 underline">
                    Bỏ
                  </button>
                </span>
              </div>
              {f.status === "uploading" && (
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-200">
                  <div className="h-full bg-blue-600 transition-all" style={{ width: `${f.progress}%` }} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <div>
        <textarea
          value={content}
          maxLength={SUBMISSION_CONTENT_MAX}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Bài làm hoặc ghi chú cho giáo viên (không bắt buộc nếu có file)"
          className="min-h-20 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <p className="text-right text-xs text-gray-500">
          {content.length}/{SUBMISSION_CONTENT_MAX} ký tự
        </p>
      </div>

      {isLate && (
        <div className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <InlineIcon icon={TriangleAlert} />
          Đã quá hạn. Bài sẽ bị đánh dấu nộp muộn.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={submit}
          disabled={!canSubmit}
          className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? "Đang nộp…" : "Nộp bài"}
        </button>
        {hint && <span className="text-xs text-gray-500">{hint}</span>}
      </div>
    </div>
  );
}
