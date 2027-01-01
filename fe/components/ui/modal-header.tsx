import type { ReactNode } from "react";
import { X, type LucideIcon } from "lucide-react";
import { IconTile, type IconTone } from "@/components/ui/icon";

interface ModalHeaderProps {
  icon: LucideIcon;
  tone?: IconTone;
  title: ReactNode;
  /** Dòng phụ dưới tên hộp. */
  detail?: ReactNode;
  /** Không đặt thì không có nút đóng ở góc, vd. hộp đã có nút Hủy. */
  onClose?: () => void;
  /** Nút thêm trước nút đóng. */
  children?: ReactNode;
}

/** Đầu hộp của các hộp tự dựng ở quản trị. Hộp mới thì dùng DialogHeader trong ui/dialog. */
export function ModalHeader({ icon, tone, title, detail, onClose, children }: ModalHeaderProps) {
  return (
    <div className="flex flex-wrap items-start gap-3">
      <IconTile icon={icon} tone={tone} />
      <div className="min-w-0 flex-1">
        <h2 className="wrap-break-word text-lg font-extrabold leading-snug text-gray-900">{title}</h2>
        {detail && <div className="wrap-break-word text-sm text-gray-600">{detail}</div>}
      </div>
      {/* Ở điện thoại, nút thêm xuống dòng riêng để không ép tên hộp. */}
      {children && <div className="order-last w-full sm:order-none sm:w-auto">{children}</div>}
      {onClose && (
        <button
          type="button"
          aria-label="Đóng"
          onClick={onClose}
          className="-mr-2 -mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      )}
    </div>
  );
}
