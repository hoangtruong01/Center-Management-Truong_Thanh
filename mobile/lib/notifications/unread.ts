/**
 * Unread numbers come from GET /notifications/unread-count: the phone only has
 * the pages read so far. `byStudent` has the children with unread ones only.
 */
export interface Unread {
  unreadCount: number;
  unreadByStudent: Record<string, number>;
}

interface Item {
  studentId: string | null;
}

/** Same numbers after these unread notifications came in (+1), or were read or deleted (-1). */
export function shiftUnread(now: Unread, items: Item[], by: 1 | -1): Unread {
  const unreadByStudent = { ...now.unreadByStudent };
  for (const { studentId } of items) {
    if (!studentId) continue;
    const left = (unreadByStudent[studentId] ?? 0) + by;
    if (left > 0) unreadByStudent[studentId] = left;
    else delete unreadByStudent[studentId];
  }
  return { unreadCount: Math.max(0, now.unreadCount + by * items.length), unreadByStudent };
}

/**
 * Parent looking at one child: unread ones shown (that child's and those not
 * about a child), and the ones about the other children. childId null: no filter.
 */
export function unreadFor(
  now: Unread,
  childId: string | null,
): { shown: number; others: number; otherIds: string[] } {
  if (!childId) return { shown: now.unreadCount, others: 0, otherIds: [] };
  const otherIds = Object.keys(now.unreadByStudent).filter((id) => id !== childId);
  const others = otherIds.reduce((sum, id) => sum + now.unreadByStudent[id], 0);
  return { shown: Math.max(0, now.unreadCount - others), others, otherIds };
}
