/**
 * Lists the server sends page by page (notifications, chat messages):
 * GET …?limit=30&before=<nextCursor of the page before> → { items, nextCursor }.
 * nextCursor null: nothing older. A server without paging answers a plain
 * array: one complete page.
 */
export const PAGE_SIZE = 30;

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

export function readPage<T = any>(data: any): CursorPage<T> {
  if (Array.isArray(data)) return { items: data, nextCursor: null };
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    nextCursor: typeof data?.nextCursor === "string" && data.nextCursor ? data.nextCursor : null,
  };
}

interface WithId {
  _id: string;
}

/**
 * The first page again while older ones are loaded. When the two lists meet,
 * the older items stay (joined: the old cursor is still the right one), else
 * only the new page is kept: items in between would be missing. Newest first.
 */
export function joinNewest<T extends WithId>(loaded: T[], page: T[]): { list: T[]; joined: boolean } {
  const last = page[page.length - 1];
  const at = last ? loaded.findIndex((x) => x._id === last._id) : -1;
  if (at < 0) return { list: page, joined: false };
  return { list: [...page, ...loaded.slice(at + 1)], joined: true };
}

/** Next older page at the end; an item already in the list is not repeated. Newest first. */
export function addOlder<T extends WithId>(loaded: T[], page: T[]): T[] {
  const ids = new Set(loaded.map((x) => x._id));
  return [...loaded, ...page.filter((x) => !ids.has(x._id) && ids.add(x._id))];
}
