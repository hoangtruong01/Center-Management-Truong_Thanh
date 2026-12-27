import { joinNewest } from "@/lib/paging/cursor-page";

/**
 * The newest page of a conversation again (oldest message first, as shown).
 * Older pages already loaded stay when the two meet (joined). A live message
 * that arrived while the page was on its way is newer than it: kept at the end.
 */
export function withNewestPage<T extends { _id: string; createdAt: string }>(
  loaded: T[] | undefined,
  page: T[],
): { list: T[]; joined: boolean } {
  const current = loaded || [];
  const { list, joined } = joinNewest([...current].reverse(), [...page].reverse());
  const ids = new Set(page.map((m) => m._id));
  const newest = page.length ? new Date(page[page.length - 1].createdAt).getTime() : 0;
  const live = current.filter((m) => !ids.has(m._id) && new Date(m.createdAt).getTime() >= newest);
  return { list: [...list.reverse(), ...live], joined };
}
