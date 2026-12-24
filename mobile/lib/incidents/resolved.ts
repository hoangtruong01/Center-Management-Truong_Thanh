/**
 * Name of whoever resolved an incident. GET /incidents/my-incidents may return
 * resolvedBy as a bare id (not populated) until BE populates it; then there is
 * no name and the "bởi …" line is hidden.
 */
export function resolverName(resolvedBy: unknown): string | null {
  if (!resolvedBy || typeof resolvedBy !== "object") return null;
  const name = (resolvedBy as { name?: unknown }).name;
  return typeof name === "string" && name.trim() ? name.trim() : null;
}
