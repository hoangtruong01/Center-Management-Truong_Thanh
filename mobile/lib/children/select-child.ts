/**
 * Which child a parent sees (ACC-01, DAT-03). An archived child stays in the
 * list so the parent can look back, but is never picked by default.
 */
interface ChildLike {
  _id: string;
  archivedAt?: string;
}

/**
 * In order: the child selected in this session, the one remembered from last
 * time (not when archived since), the first active child, any child.
 */
export function pickChild<T extends ChildLike>(
  children: T[],
  currentId?: string | null,
  rememberedId?: string | null,
): T | null {
  return (
    children.find((c) => c._id === currentId) ??
    children.find((c) => c._id === rememberedId && !c.archivedAt) ??
    children.find((c) => !c.archivedAt) ??
    children[0] ??
    null
  );
}

/** The request is about this child (id in the path or in the query). */
export function isAboutChild(
  config: { url?: string; params?: any } | null | undefined,
  childId: string | null | undefined,
): boolean {
  if (!config || !childId) return false;
  const inPath = String(config.url ?? "").split(/[/?&=]/).includes(childId);
  return inPath || Object.values(config.params ?? {}).some((v) => String(v) === childId);
}
