import { router } from "expo-router";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useChildrenStore } from "@/lib/stores/children-store";
import { childOfLink } from "@/lib/payments/fee-link";
import { routeForPush } from "@/lib/push/push";

/**
 * Parent: make the child a notification is about the selected child, so the
 * opened screen shows that child's data. No-op for other roles.
 * Returns false when the parent is no longer linked to that child: the screen
 * would show another child's data (a failed load is not "no longer linked").
 */
export async function selectChildFor(studentId?: string | null): Promise<boolean> {
  const user = useAuthStore.getState().user;
  if (user?.role !== "parent" || !studentId) return true;
  const find = () =>
    useChildrenStore.getState().children.find((c) => String(c._id) === String(studentId));
  // Not in the list: not loaded yet, or linked just now ("child_linked").
  if (!find()) await useChildrenStore.getState().fetchChildren(user._id).catch(() => {});
  const child = find();
  if (child && String(useChildrenStore.getState().selectedChild?._id) !== String(child._id)) {
    useChildrenStore.getState().setSelectedChild(child);
  }
  const { loadFailed, isLoading, parentId } = useChildrenStore.getState();
  return !!child || loadFailed || isLoading || parentId !== user._id;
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

/** Switch child (parent) then open the route; Home when the child is unlinked. */
export async function openNotificationTarget(target: {
  studentId?: string | null;
  route?: string | null;
}): Promise<void> {
  if (!(await selectChildFor(target.studentId || childOfLink(target.route)))) {
    router.push("/(tabs)" as any);
    return;
  }
  const screen = routeForPush({ route: target.route ?? undefined });
  // A day of the timetable: gone to again even when it was the last one asked for
  const route = screen.includes("/schedule?date=") ? `${screen}&at=${Date.now()}` : screen;
  try {
    router.push(route as any);
  } catch {
    router.push("/notifications" as any);
  }
}
