"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface RejectDialogProps {
  /** Việc sắp làm, dạng câu hỏi: "Từ chối 3 yêu cầu chuyển lớp?" */
  title: string;
  /** Điều sẽ xảy ra sau đó. */
  description?: string;
  /** Đúng tên hành động: "Từ chối 3 yêu cầu". */
  confirmLabel: string;
  onClose: () => void;
  /** Có thì lý do là bắt buộc; đây là câu nhắc khi để trống. */
  requiredText?: string;
  busy?: boolean;
  error?: string;
  /** Lý do đã bỏ khoảng trắng hai đầu; không nhập thì là undefined. */
  onReject: (reason?: string) => void;
}

/** Hỏi lại trước khi từ chối, kèm ô lý do. Việc không cần lý do thì dùng useConfirm(). */
export default function RejectDialog({
  title,
  description,
  confirmLabel,
  requiredText,
  busy,
  error,
  onClose,
  onReject,
}: RejectDialogProps) {
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const close = () => {
    if (!busy) onClose();
  };
  const submit = () => {
    const text = reason.trim();
    if (requiredText && !text) {
      setMissing(true);
      reasonRef.current?.focus();
      return;
    }
    onReject(text || undefined);
  };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent
        className="max-w-md"
        aria-describedby={description ? "reject-description" : undefined}
      >
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="wrap-break-word">{title}</DialogTitle>
          {description && (
            <DialogDescription id="reject-description" className="text-gray-700">
              {description}
            </DialogDescription>
          )}
        </DialogHeader>
        <label className="mt-3 block text-sm text-gray-700">
          Lý do từ chối ({requiredText ? "bắt buộc" : "không bắt buộc"})
          <textarea
            ref={reasonRef}
            autoFocus
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setMissing(false);
            }}
            disabled={busy}
            aria-required={!!requiredText}
            aria-invalid={missing}
            aria-describedby={missing ? "reject-missing" : undefined}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </label>
        {missing && (
          <p id="reject-missing" role="alert" className="mt-1 text-sm text-red-700">
            {requiredText}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" className="min-h-10" disabled={busy} onClick={close}>
            Hủy
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="min-h-10"
            disabled={busy}
            onClick={submit}
          >
            {busy ? "Đang gửi..." : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
