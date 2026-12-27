/**
 * Con mà phụ huynh đang xem (ACC-01, DAT-03). Con đã lưu trữ vẫn nằm trong danh sách để xem lại,
 * nhưng không tự được chọn. Cùng quy tắc với app: mobile/lib/children/select-child.ts.
 */
interface ChildLike {
  _id: string;
  archivedAt?: string;
}

/** Theo thứ tự: con đang xem, con đã chọn lần trước, con đầu tiên còn học, con bất kỳ. */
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

/** Con còn học đứng trước, giữ nguyên thứ tự BE trả về trong mỗi nhóm. */
export const activeFirst = <T extends ChildLike>(children: T[]): T[] => [
  ...children.filter((c) => !c.archivedAt),
  ...children.filter((c) => c.archivedAt),
];

// Chỉ nhớ mã, không nhớ tên hay thông tin của con. Mỗi tài khoản phụ huynh một ô riêng.
const storageKey = (parentId: string) => `selected-child:${parentId}`;

export function rememberedChildId(parentId: string): string | null {
  try {
    return localStorage.getItem(storageKey(parentId));
  } catch {
    return null;
  }
}

export function rememberChild(parentId: string, childId: string) {
  try {
    localStorage.setItem(storageKey(parentId), childId);
  } catch {
    // Trình duyệt chặn lưu: lần sau mở lại sẽ về con đầu tiên.
  }
}
