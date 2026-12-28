import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

/** Máy đang bật "giảm chuyển động". CSS đã tự xử lý trong globals.css, hàm này cho phần chạy bằng JS. */
export const prefersReducedMotion = () => window.matchMedia(QUERY).matches;

const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/** Như trên, tự cập nhật khi người dùng đổi cài đặt. Dùng cho biểu đồ. */
export const useReducedMotion = () =>
  useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
