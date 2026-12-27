"use client";

import { useState } from "react";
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
  /** Lý do đã bỏ khoảng trắng hai đầu; không nhập thì là undefined. */
  onReject: (reason?: string) => void;
}

/** Hỏi lại trước khi từ chối, kèm ô lý do không bắt buộc. Việc không cần lý do thì dùng useConfirm(). */
export default function RejectDialog({
  title,
  description,
  confirmLabel,
  onClose,
  onReject,
}: RejectDialogProps) {
  const [reason, setReason] = useState("");

  return (
    <Dialog open onOpenChange={onClose}>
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
          Lý do từ chối (không bắt buộc)
          <textarea
            autoFocus
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </label>
        <DialogFooter>
          <Button type="button" variant="outline" className="min-h-10" onClick={onClose}>
            Hủy
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="min-h-10"
            onClick={() => onReject(reason.trim() || undefined)}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
