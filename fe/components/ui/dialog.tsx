"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useModal } from "@/components/ui/use-modal";
import { cn } from "@/lib/utils";

interface DialogContextType {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Nối tiêu đề với hộp: tiêu đề là tên của hộp khi trình đọc màn hình đọc. */
  titleId: string;
}

const DialogContext = React.createContext<DialogContextType | undefined>(undefined);

function useDialog(part: string) {
  const context = React.useContext(DialogContext);
  if (!context) throw new Error(`${part} must be used within Dialog`);
  return context;
}

interface DialogProps {
  children: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function Dialog({ children, open = false, onOpenChange }: DialogProps) {
  const titleId = React.useId();
  return (
    <DialogContext.Provider value={{ open, onOpenChange: onOpenChange ?? (() => {}), titleId }}>
      {children}
    </DialogContext.Provider>
  );
}

type DialogContentProps = React.HTMLAttributes<HTMLDivElement>;

/** Hộp phải có DialogTitle. Muốn đứng sẵn ở nút hoặc ô nào thì gắn autoFocus vào đó. */
export function DialogContent(props: DialogContentProps) {
  const { open } = useDialog("DialogContent");
  return open ? createPortal(<DialogBox {...props} />, document.body) : null;
}

function DialogBox({ children, className, ...props }: DialogContentProps) {
  const { onOpenChange, titleId } = useDialog("DialogContent");
  const boxRef = React.useRef<HTMLDivElement>(null);
  const close = () => onOpenChange(false);
  useModal(boxRef, close);

  return (
    // z-70: trên các hộp tự dựng cũ (z-50, z-60), dưới hộp bắt đổi mật khẩu (z-100).
    <div className="fixed inset-0 z-70 flex items-center justify-center">
      <div
        aria-hidden
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={close}
      />
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          // dvh: tính cả lúc thanh địa chỉ của điện thoại đang hiện, nút cuối hộp luôn cuộn tới được.
          "relative mx-4 max-h-[90dvh]! w-full max-w-lg overflow-y-auto overscroll-contain rounded-xl bg-white p-6 shadow-xl outline-none animate-in fade-in zoom-in-95 duration-200",
          className,
        )}
        {...props}
      >
        <button
          type="button"
          aria-label="Đóng"
          className="absolute right-4 top-4 text-gray-500 transition-colors hover:text-gray-700"
          onClick={close}
        >
          <X className="h-6 w-6" aria-hidden />
        </button>
        {children}
      </div>
    </div>
  );
}

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)}
      {...props}
    />
  );
}

export function DialogTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  const { titleId } = useDialog("DialogTitle");
  return (
    <h2
      id={titleId}
      className={cn("text-lg font-semibold leading-snug tracking-tight", className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-sm text-gray-500", className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}
