import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

interface OpenModal {
  box: HTMLElement;
  close: () => void;
}

/** Các hộp đang mở, hộp trên cùng nằm cuối. Chỉ hộp trên cùng nhận phím. */
const openModals: OpenModal[] = [];
let unlockScroll = () => {};

const FOCUSABLE =
  "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]";

const focusableIn = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.tabIndex >= 0 && el.getClientRects().length > 0,
  );

function onKeyDown(e: KeyboardEvent) {
  const top = openModals.at(-1);
  // isComposing: Escape và Tab lúc này là của bộ gõ.
  if (!top || e.isComposing) return;
  const { box } = top;
  const current = document.activeElement;
  const isInside = box.contains(current);
  // Đang đứng ở lớp khác nằm trên hộp (vd. thông báo nổi): phím là của lớp đó.
  if (!isInside && current && current !== document.body) return;

  if (e.key === "Escape") {
    // Không để hộp hoặc bảng nằm dưới đóng theo.
    e.stopPropagation();
    if (!e.repeat) top.close();
    return;
  }
  if (e.key !== "Tab") return;

  const items = focusableIn(box);
  const first = items[0] ?? box;
  const last = items.at(-1) ?? box;
  const isLeaving =
    !isInside ||
    items.length === 0 ||
    (e.shiftKey ? current === first || current === box : current === last);
  if (!isLeaving) return;
  e.preventDefault();
  (e.shiftKey ? last : first).focus();
}

/** Khoá cuộn trang nền, chừa đúng bề rộng thanh cuộn để trang không xê dịch. */
function lockScroll() {
  const { style } = document.body;
  const before = { overflow: style.overflow, paddingRight: style.paddingRight };
  const scrollbar = window.innerWidth - document.documentElement.clientWidth;
  style.overflow = "hidden";
  if (scrollbar > 0) style.paddingRight = `${scrollbar}px`;
  return () => {
    Object.assign(style, before);
  };
}

/**
 * Bàn phím và cuộn trang cho một hộp thoại, gọi trong component chỉ có mặt khi hộp đang mở:
 * tiêu điểm vào hộp (hoặc phần tử có autoFocus), Tab đi vòng trong hộp, Escape đóng hộp trên cùng,
 * đóng xong tiêu điểm về nút đã mở hộp.
 */
export function useModal(boxRef: RefObject<HTMLElement | null>, close: () => void) {
  // Đọc lúc dựng: sau đó autoFocus trong hộp đã lấy mất tiêu điểm.
  const [opener] = useState(() => document.activeElement);
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const modal: OpenModal = { box, close: () => closeRef.current() };
    if (openModals.length === 0) {
      unlockScroll = lockScroll();
      window.addEventListener("keydown", onKeyDown, true);
    }
    openModals.push(modal);
    if (!box.contains(document.activeElement)) box.focus({ preventScroll: true });

    return () => {
      openModals.splice(openModals.indexOf(modal), 1);
      if (openModals.length === 0) {
        unlockScroll();
        window.removeEventListener("keydown", onKeyDown, true);
      }
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      } else {
        openModals.at(-1)?.box.focus({ preventScroll: true });
      }
    };
  }, [boxRef, opener]);
}
