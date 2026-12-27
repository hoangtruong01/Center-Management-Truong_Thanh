"use client";

import type { CSSProperties } from "react";
import { X } from "lucide-react";
import { ToastContainer, type CloseButtonProps } from "react-toastify";

/** Đậm hơn màu chữ mặc định của thư viện cho dễ đọc. */
const TEXT_STYLE = {
  "--toastify-text-color-light": "var(--color-gray-800)",
} as CSSProperties;

/**
 * Nơi duy nhất hiện thông báo nổi, gắn ở app/layout.tsx; gọi qua lib/notify.ts.
 * Nằm góc trên và hiện tối đa 3 thông báo, để không che thanh dưới và nút chat trên điện thoại.
 * Mỗi thông báo có role="alert" (mặc định của thư viện) nên trình đọc màn hình đọc ngay.
 */
export default function Toaster() {
  return (
    <ToastContainer
      aria-label="Thông báo nổi, bấm Alt + T để chuyển tới"
      limit={3}
      // Font của trang; có "!" vì thư viện đặt font riêng cho từng thông báo
      toastClassName="font-sans!"
      style={TEXT_STYLE}
      closeButton={CloseButton}
    />
  );
}

function CloseButton({ closeToast }: CloseButtonProps) {
  return (
    <button
      type="button"
      aria-label="Đóng thông báo"
      onClick={closeToast}
      className="-my-1 -mr-2 ml-auto shrink-0 self-start rounded-lg p-2 text-gray-600 hover:bg-gray-100 hover:text-gray-900"
    >
      <X className="h-4 w-4" aria-hidden />
    </button>
  );
}
