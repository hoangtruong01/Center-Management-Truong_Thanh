/**
 * Text for the parent home card when no child is shown. Decided by the result
 * of loading the children list (GET /users/parent/:id/children), not by
 * user.childEmail: a parent can have childEmail set and still no linked child.
 */
export const CHILD_LOADING_TEXT = "Đang tải thông tin con...";
export const CHILD_LOAD_FAILED_TEXT =
  "Không tải được thông tin con. Kéo xuống để thử lại.";
export const CHILD_NOT_LINKED_TEXT = "Chưa liên kết tài khoản con";

export interface ChildLinkState {
  isLoading: boolean;
  loadFailed: boolean;
  /** parent whose children list was loaded successfully, or null */
  loadedParentId: string | null;
  userId?: string | null;
}

export function childLinkText(s: ChildLinkState): string {
  if (s.isLoading) return CHILD_LOADING_TEXT;
  if (s.loadFailed) return CHILD_LOAD_FAILED_TEXT;
  // Not loaded yet for this account (first render, before the fetch starts).
  if (!s.userId || s.loadedParentId !== s.userId) return CHILD_LOADING_TEXT;
  return CHILD_NOT_LINKED_TEXT;
}
