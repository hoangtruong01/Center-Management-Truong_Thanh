import { useEffect, useRef } from "react";

/**
 * Bàn phím cho hộp thoại: mở ra thì đứng ở nút an toàn (gắn ref trả về), Escape để đóng,
 * đóng xong trở lại nút đã mở hộp.
 */
export function useModalFocus(close: () => void) {
  const safeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener = document.activeElement;
    safeButton.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [close]);

  return safeButton;
}
