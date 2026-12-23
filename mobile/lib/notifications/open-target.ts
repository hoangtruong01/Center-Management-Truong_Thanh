import { router } from "expo-router";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useChildrenStore } from "@/lib/stores/children-store";
import { routeForPush } from "@/lib/push/push";

/**
 * Parent: make the child a notification is about the selected child, so the
 * opened screen shows that child's data. No-op for other roles.
 */
export async function selectChildFor(studentId?: string | null): Promise<void> {
  const user = useAuthStore.getState().user;
  if (user?.role !== "parent" || !studentId) return;
  const store = useChildrenStore.getState();
  if (store.children.length === 0) await store.fetchChildren(user._id).catch(() => {});
  const child = useChildrenStore
    .getState()
    .children.find((c) => String(c._id) === String(studentId));
  if (child && String(useChildrenStore.getState().selectedChild?._id) !== String(child._id)) {
    useChildrenStore.getState().setSelectedChild(child);
  }
}

/**
 * Safe in-app screen for a notification link, or null when there is none or
 * it is not an internal path (routeForPush falls back to Notifications).
 */
export function inAppRouteFor(link?: string | null): string | null {
  if (!link) return null;
  const route = routeForPush({ route: link });
  return route === "/notifications" ? null : route;
}

/** Switch child (parent) then open the route; falls back to Notifications. */
export async function openNotificationTarget(target: {
  studentId?: string | null;
  route?: string | null;
}): Promise<void> {
  await selectChildFor(target.studentId);
  const route = routeForPush({ route: target.route ?? undefined });
  try {
    router.push(route as any);
  } catch {
    router.push("/notifications" as any);
  }
}
