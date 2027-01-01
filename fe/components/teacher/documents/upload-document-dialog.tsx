"use client";

import { useId, useRef, useState } from "react";
import { FolderUp, Globe, Lock, X, type LucideIcon } from "lucide-react";
import { FileTile } from "@/components/documents/file-tile";
import { IconTile, InlineIcon } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Class } from "@/lib/stores/classes-store";
import type { DocumentVisibility, UploadDocumentDto } from "@/lib/stores/documents-store";
import { cn } from "@/lib/utils";

const ACCEPT =
  ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.gif,.webp,.mp4,.webm,.mp3,.wav,.zip,.rar,.txt";
const LABEL = "mb-1 block text-sm font-medium text-gray-700";
const FIELD =
  "w-full border rounded-lg px-3 py-2 focus:ring-2 focus:ring-blue-500 focus:border-blue-500";

const SCOPES: { value: DocumentVisibility; label: string; icon: LucideIcon }[] = [
  { value: "class", label: "Chỉ lớp học", icon: Lock },
  { value: "community", label: "Cộng đồng (tất cả)", icon: Globe },
];

/** Cùng mức với BE. */
const MAX_MB = 50;

function fileSize(bytes: number) {
  if (bytes === 0) return "0 Bytes";
  const units = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / 1024 ** i).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} ${units[i]}`;
}

const isTooBig = (file: File) => file.size > MAX_MB * 1024 * 1024;

/** Tiêu đề gợi ý: tên tệp bỏ phần đuôi. */
const titleOf = (file: File) => file.name.replace(/\.[^/.]+$/, "");

interface UploadDocumentDialogProps {
  classes: Class[];
  /** Tệp thả thẳng vào màn Tài liệu. */
  initialFile?: File;
  onClose: () => void;
  /** Tự báo kết quả và tự đóng hộp khi xong; lỗi thì hộp giữ nguyên để thử lại. */
  onUpload: (file: File, data: UploadDocumentDto) => Promise<void>;
}

/** Giáo viên tải tài liệu lên: kéo thả hoặc chọn tệp. */
export default function UploadDocumentDialog({
  classes,
  initialFile,
  onClose,
  onUpload,
}: UploadDocumentDialogProps) {
  const firstFile = initialFile && isTooBig(initialFile) ? undefined : initialFile;
  const [title, setTitle] = useState(firstFile ? titleOf(firstFile) : "");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(firstFile ?? null);
  const [tooBig, setTooBig] = useState(initialFile && !firstFile ? initialFile.name : "");
  const [classIds, setClassIds] = useState<string[]>([]);
  const [visibility, setVisibility] = useState<DocumentVisibility>("class");
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const confirm = useConfirm();
  const id = useId();

  const isDirty = !!file || !!title.trim() || !!description.trim();

  // Nút Huỷ, nút Đóng, Escape và bấm ra ngoài hộp đều đi qua đây.
  const close = async () => {
    if (isUploading) return;
    if (isDirty) {
      const isLeaving = await confirm({
        title: "Đóng mà không tải tài liệu lên?",
        description: "Tệp đã chọn và nội dung vừa nhập sẽ mất.",
        confirmLabel: "Đóng, không tải lên",
        danger: true,
      });
      if (!isLeaving) return;
    }
    onClose();
  };

  const pickFile = (picked: File | undefined) => {
    if (!picked) return;
    if (isTooBig(picked)) {
      setTooBig(picked.name);
      return;
    }
    setTooBig("");
    setFile(picked);
    if (!title) setTitle(titleOf(picked));
  };

  const toggleClass = (classId: string) =>
    setClassIds((ids) =>
      ids.includes(classId) ? ids.filter((x) => x !== classId) : [...ids, classId],
    );

  const submit = async () => {
    if (!title || !file || isUploading) return;
    setIsUploading(true);
    try {
      await onUpload(file, {
        title,
        description,
        classIds: classIds.length > 0 ? classIds : undefined,
        visibility,
      });
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent>
        <DialogHeader className="mb-4 pr-8 text-left">
          <DialogTitle className="text-xl font-bold text-gray-900">Tải lên tài liệu mới</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div
            className={cn(
              "relative border-2 border-dashed rounded-lg p-6 text-center transition-colors cursor-pointer has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-blue-500",
              isDragging
                ? "border-blue-500 bg-blue-50"
                : file
                  ? "border-green-500 bg-green-50"
                  : "border-gray-300 hover:border-gray-400",
            )}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setIsDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              pickFile(e.dataTransfer.files[0]);
            }}
            onClick={() => fileInputRef.current?.click()}
          >
            {/* Ẩn khỏi mắt nhưng bàn phím vẫn vào được: Enter hoặc phím cách mở bảng chọn tệp. */}
            <input
              ref={fileInputRef}
              type="file"
              className="sr-only"
              aria-label="Chọn tệp tài liệu"
              aria-describedby={`${id}-file`}
              accept={ACCEPT}
              // Không để khung bên ngoài mở bảng chọn tệp thêm lần nữa.
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                pickFile(e.target.files?.[0]);
                // Bỏ tệp rồi chọn lại đúng tệp đó vẫn phải nhận.
                e.target.value = "";
              }}
            />
            {file ? (
              <div className="flex items-center justify-center gap-3">
                <FileTile ext={file.name.split(".").pop()?.toLowerCase() ?? ""} />
                <div id={`${id}-file`} className="min-w-0 text-left">
                  <p className="font-medium text-gray-900 truncate max-w-62.5">{file.name}</p>
                  <p className="text-sm text-gray-500">{fileSize(file.size)}</p>
                </div>
                <button
                  type="button"
                  aria-label={`Bỏ tệp ${file.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setFile(null);
                    fileInputRef.current?.focus();
                  }}
                  className="ml-2 p-1 hover:bg-red-100 rounded text-red-700"
                >
                  <X aria-hidden className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <>
                <IconTile icon={FolderUp} className="mx-auto mb-2" />
                <div id={`${id}-file`}>
                  <p className="text-gray-600 font-medium">
                    Kéo thả file vào đây hoặc click để chọn
                  </p>
                  <p className="text-sm text-gray-500 mt-1">
                    Hỗ trợ: PDF, Word, Excel, PowerPoint, Ảnh, Video, Audio, ZIP (tối đa {MAX_MB} MB)
                  </p>
                </div>
              </>
            )}
          </div>

          {tooBig && (
            <p role="alert" className="text-sm text-red-700">
              {tooBig} lớn hơn {MAX_MB} MB, hãy chọn tệp nhỏ hơn.
            </p>
          )}

          <div>
            <label htmlFor={`${id}-title`} className={LABEL}>
              Tiêu đề{" "}
              <span className="text-red-600" aria-hidden>
                *
              </span>
            </label>
            <input
              id={`${id}-title`}
              type="text"
              aria-required
              className={FIELD}
              placeholder="VD: Tài liệu Toán 10 - Chương 1"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor={`${id}-description`} className={LABEL}>
              Mô tả
            </label>
            <textarea
              id={`${id}-description`}
              className={FIELD}
              placeholder="Mô tả ngắn về tài liệu..."
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div role="group" aria-labelledby={`${id}-classes`} aria-describedby={`${id}-classes-hint`}>
            <p id={`${id}-classes`} className={cn(LABEL, "mb-2")}>
              Chọn lớp chia sẻ
            </p>
            <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto p-2 border rounded-lg bg-gray-50">
              {classes.length === 0 ? (
                <p className="text-sm text-gray-500">Bạn chưa có lớp nào</p>
              ) : (
                classes.map((cls) => {
                  const isSelected = classIds.includes(cls._id);
                  return (
                    <button
                      key={cls._id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => toggleClass(cls._id)}
                      className={cn(
                        "px-3 py-1 rounded-full text-sm transition-colors",
                        isSelected
                          ? "bg-blue-600 text-white"
                          : "bg-white border border-gray-300 text-gray-700 hover:bg-gray-100",
                      )}
                    >
                      {cls.name}
                    </button>
                  );
                })
              )}
            </div>
            <p id={`${id}-classes-hint`} className="text-xs text-gray-500 mt-1">
              Không chọn = chia sẻ với tất cả lớp của bạn
            </p>
          </div>

          <div role="radiogroup" aria-labelledby={`${id}-scope`}>
            <p id={`${id}-scope`} className={cn(LABEL, "mb-2")}>
              Phạm vi chia sẻ
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {SCOPES.map(({ value, label, icon }) => (
                <label key={value} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name={`${id}-scope`}
                    checked={visibility === value}
                    onChange={() => setVisibility(value)}
                    className="w-4 h-4"
                  />
                  <span className="text-sm">
                    <InlineIcon icon={icon} />
                    {label}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex gap-3 pt-4">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={close}
              disabled={isUploading}
            >
              Hủy
            </Button>
            <Button
              type="button"
              className={cn("flex-1", isUploading && "cursor-not-allowed opacity-60")}
              onClick={submit}
              disabled={!title || !file}
              // Không khoá hẳn lúc đang tải: khoá thì mất tiêu điểm bàn phím.
              aria-disabled={isUploading || undefined}
            >
              {isUploading ? "Đang tải..." : "Tải lên"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
