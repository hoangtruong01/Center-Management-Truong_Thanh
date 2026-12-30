import { flushSync } from "react-dom";
import { prefersReducedMotion } from "@/lib/motion";

const EASE = "cubic-bezier(0.2, 0.7, 0.2, 1)";

/** Các dòng trượt sang phải và mờ dần, những dòng dưới dồn lên lấp chỗ. */
function slideOut(rows: HTMLElement[]): Animation[] {
  const moves: Animation[] = [];
  const all = [...(rows[0].parentElement?.children ?? [])];
  const boxes = all.map((el) => el.getBoundingClientRect());
  let gap = 0;
  all.forEach((el, i) => {
    if (rows.includes(el as HTMLElement)) {
      gap += (boxes[i + 1]?.top ?? boxes[i].bottom) - boxes[i].top;
      moves.push(
        el.animate(
          { opacity: [1, 0], transform: ["none", "translateX(60px)"] },
          { duration: 200, easing: EASE, fill: "forwards" },
        ),
      );
    } else if (gap > 0) {
      moves.push(
        el.animate(
          { transform: ["none", `translateY(${-gap}px)`] },
          { duration: 240, delay: 120, easing: EASE, fill: "forwards" },
        ),
      );
    }
  });
  return moves;
}

/** Dòng còn lại gần nhất: dưới trước, trên sau. */
function neighbour(rows: HTMLElement[]): HTMLElement | undefined {
  const all = [...(rows[0]?.parentElement?.children ?? [])] as HTMLElement[];
  const at = all.indexOf(rows[0]);
  const isLeft = (el: HTMLElement) =>
    el.isConnected && el.tagName === rows[0].tagName && !rows.includes(el);
  return all.slice(at).find(isLeft) ?? all.slice(0, Math.max(at, 0)).reverse().find(isLeft);
}

/** Người dùng đã sang gõ ở ô khác trong lúc chờ thì không giật con trỏ đi. */
const isTyping = () => !!document.activeElement?.matches("input, textarea, select");

/** Đứng vào một phần tử vốn không nhận bàn phím, để trình đọc màn hình đọc nó. */
export function focusOn(el: HTMLElement | null | undefined) {
  if (!el) return;
  if (el.tabIndex < 0) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

interface RemoveRowOptions {
  /** Đứng vào đâu khi không còn dòng nào. Gọi sau khi đã bỏ dòng. */
  rest?: () => HTMLElement | null;
  /** false: nơi gọi tự đặt con trỏ. */
  focus?: boolean;
}

/**
 * Bỏ dòng vừa xử lý xong: trượt ra rồi mới gọi `remove`, con trỏ sang dòng kế tiếp.
 * Dòng không có trên màn hoặc máy bật giảm chuyển động thì bỏ ngay.
 */
export async function removeRows(
  picked: (HTMLElement | null | undefined)[],
  remove: () => void,
  { rest, focus = true }: RemoveRowOptions = {},
) {
  const rows = picked.filter((row) => !!row && row.getClientRects().length > 0) as HTMLElement[];
  const next = neighbour(rows);
  const moves = rows.length > 0 && !document.hidden && !prefersReducedMotion() ? slideOut(rows) : [];
  await Promise.allSettled(moves.map((move) => move.finished));
  flushSync(remove);
  moves.forEach((move) => move.cancel());
  if (focus && rows.length > 0 && !isTyping()) focusOn(next?.isConnected ? next : rest?.());
}

export const removeRow = (
  row: HTMLElement | null | undefined,
  remove: () => void,
  options?: RemoveRowOptions,
) => removeRows([row], remove, options);
