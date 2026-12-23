/**
 * Branch label on an evaluation period card (admin).
 *
 * branchId may come populated ({ _id, name }), as a bare id string (not
 * populated), or empty (the period covers every branch).
 */
export const ALL_BRANCHES = "Tất cả cơ sở";
export const UNKNOWN_BRANCH = "Cơ sở không còn trong danh sách";

type BranchRef = { _id?: string; name?: string } | string | null | undefined;

export function periodBranchLabel(
  branchId: BranchRef,
  branches: { _id: string; name: string }[] = [],
): string {
  if (!branchId) return ALL_BRANCHES;
  const id = typeof branchId === "object" ? String(branchId._id ?? "") : String(branchId);
  const name = typeof branchId === "object" ? branchId.name?.trim() : "";
  if (name) return name;
  if (!id) return ALL_BRANCHES;
  return branches.find((b) => String(b._id) === id)?.name?.trim() || UNKNOWN_BRANCH;
}
