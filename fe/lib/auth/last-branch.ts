/**
 * Nhớ cơ sở của lần đăng nhập thành công gần nhất (chỉ lưu branchId, không lưu email hay token),
 * để màn đăng nhập chọn sẵn đúng cơ sở thay vì luôn chọn cơ sở đầu tiên.
 */
export const LAST_BRANCH_KEY = "login:lastBranchId";

/** branchId đã lưu, hoặc null (chưa có, hoặc trình duyệt chặn localStorage). */
export function readLastBranchId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(LAST_BRANCH_KEY);
    return value ? value : null;
  } catch {
    return null;
  }
}

export function saveLastBranchId(branchId: string | null | undefined): void {
  if (typeof window === "undefined" || !branchId) return;
  try {
    window.localStorage.setItem(LAST_BRANCH_KEY, branchId);
  } catch {
    // Không lưu được thì lần sau chọn cơ sở đầu tiên như cũ.
  }
}

/** Cơ sở chọn sẵn: cơ sở đã lưu nếu còn trong danh sách, nếu không thì cơ sở đầu tiên. */
export function pickDefaultBranchId(
  branchIds: readonly string[],
  savedBranchId: string | null,
): string {
  if (savedBranchId && branchIds.includes(savedBranchId)) return savedBranchId;
  return branchIds[0] ?? "";
}
