import { useEffect } from "react";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useChildrenStore } from "@/lib/stores/children-store";

/**
 * Parent opened a screen directly (push, link) before Home loaded the
 * children: load them here. Returns true while the child is still unknown, so
 * the screen shows a loader instead of "no data" / "not submitted".
 */
export function useEnsureChildren(): boolean {
  const user = useAuthStore((s) => s.user);
  const parentId = user?.role === "parent" ? user._id : undefined;
  const selectedChild = useChildrenStore((s) => s.selectedChild);
  const loadedFor = useChildrenStore((s) => s.parentId);
  const loadFailed = useChildrenStore((s) => s.loadFailed);

  useEffect(() => {
    if (!parentId) return;
    const s = useChildrenStore.getState();
    if (s.children.length === 0 && s.parentId !== parentId) s.fetchChildren(parentId);
  }, [parentId]);

  return !!parentId && !selectedChild && loadedFor !== parentId && !loadFailed;
}
