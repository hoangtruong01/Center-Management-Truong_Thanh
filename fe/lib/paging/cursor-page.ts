/**
 * Danh sách BE trả theo trang (thông báo, tin nhắn):
 * GET …?limit=30&before=<nextCursor của trang trước> → { items, nextCursor }.
 */
export const PAGE_SIZE = 30;

export interface CursorPage<T> {
  /** Các hàm dưới đây cần xếp mới nhất trước. */
  items: T[];
  /** null = hết. */
  nextCursor: string | null;
}

interface WithId {
  _id: string;
}

/**
 * Tải lại trang mới nhất khi đã có sẵn các trang cũ hơn. Hai phần chạm nhau thì giữ phần cũ;
 * không chạm (có quá nhiều mục mới) thì chỉ lấy trang mới, vì ở giữa còn thiếu.
 */
export function joinNewest<T extends WithId>(
  loaded: CursorPage<T>,
  page: CursorPage<T>,
): CursorPage<T> {
  const last = page.items[page.items.length - 1];
  const at =
    last && page.nextCursor ? loaded.items.findIndex((x) => x._id === last._id) : -1;
  if (at < 0) return page;
  return {
    items: [...page.items, ...loaded.items.slice(at + 1)],
    nextCursor: loaded.nextCursor,
  };
}

/** Ghép trang cũ hơn vào cuối, bỏ mục đã có. */
export function addOlder<T extends WithId>(loaded: T[], page: CursorPage<T>): CursorPage<T> {
  const ids = new Set(loaded.map((x) => x._id));
  return {
    items: [...loaded, ...page.items.filter((x) => !ids.has(x._id))],
    nextCursor: page.nextCursor,
  };
}
