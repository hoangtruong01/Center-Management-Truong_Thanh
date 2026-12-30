"use client";

import { useCallback, useEffect, useRef } from "react";
import { create } from "zustand";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ConfirmOptions {
  /** Việc sắp làm, dạng câu hỏi: "Xóa tài liệu này?" */
  title: string;
  /** Điều sẽ xảy ra sau đó. */
  description?: string;
  /** Đúng tên hành động: "Xóa tài liệu", không phải "OK". */
  confirmLabel: string;
  /** Mặc định "Hủy"; đổi khi việc đang hỏi cũng là hủy. */
  cancelLabel?: string;
  /** Xóa, từ chối...: nút màu đỏ. */
  danger?: boolean;
}

interface ConfirmRequest extends ConfirmOptions {
  answer: (confirmed: boolean) => void;
}

const useConfirmStore = create<{ request: ConfirmRequest | null }>(() => ({ request: null }));

function answerRequest(request: ConfirmRequest, confirmed: boolean) {
  if (useConfirmStore.getState().request === request) {
    useConfirmStore.setState({ request: null });
  }
  request.answer(confirmed);
}

/**
 * Thay cho confirm() của trình duyệt: `if (!(await confirm({ ... }))) return;`
 * Rời màn đang hỏi (vd. bấm Back) thì hộp tự đóng và tính là không đồng ý.
 */
export function useConfirm() {
  const asked = useRef<ConfirmRequest | null>(null);

  useEffect(
    () => () => {
      if (asked.current) answerRequest(asked.current, false);
    },
    [],
  );

  return useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        const previous = useConfirmStore.getState().request;
        if (previous) answerRequest(previous, false);
        const request = { ...options, answer: resolve };
        asked.current = request;
        useConfirmStore.setState({ request });
      }),
    [],
  );
}

/** Gắn một lần ở app/layout.tsx. Luôn đứng sẵn ở "Hủy" để bấm Enter nhầm không gây hậu quả. */
export function ConfirmDialog() {
  const request = useConfirmStore((state) => state.request);
  if (!request) return null;
  const { title, description, confirmLabel, cancelLabel = "Hủy", danger } = request;

  return (
    <Dialog open onOpenChange={() => answerRequest(request, false)}>
      <DialogContent
        role="alertdialog"
        aria-describedby={description ? "confirm-description" : undefined}
        className="max-w-md"
      >
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="wrap-break-word">{title}</DialogTitle>
          {description && (
            <DialogDescription id="confirm-description" className="text-gray-700">
              {description}
            </DialogDescription>
          )}
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="min-h-10"
            autoFocus
            onClick={() => answerRequest(request, false)}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={danger ? "destructive" : "solid"}
            className="min-h-10"
            onClick={() => answerRequest(request, true)}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
