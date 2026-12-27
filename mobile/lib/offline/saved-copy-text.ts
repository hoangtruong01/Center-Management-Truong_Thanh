import type { CopyKind } from "./saved-copies";

const two = (n: number) => String(n).padStart(2, "0");

const MISSING: Record<CopyKind, string> = {
  schedule: "Mất mạng, tuần này chưa có bản lưu. Có thể thiếu buổi bù hoặc buổi nghỉ.",
  fees: "Mất mạng, học phí chưa có bản lưu.",
  grades: "Mất mạng, điểm chưa có bản lưu.",
};

export function savedCopyText(
  kind: CopyKind,
  state: number | "missing" | null,
): string | null {
  if (state === null) return null;
  if (state === "missing") return MISSING[kind];
  const d = new Date(state);
  return `Đang xem bản lưu. Cập nhật lúc ${two(d.getHours())}:${two(d.getMinutes())} ${two(d.getDate())}/${two(d.getMonth() + 1)}`;
}
