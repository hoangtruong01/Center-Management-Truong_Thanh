import { Types } from 'mongoose';

const HEX24 = /^[0-9a-f]{24}$/i;

/**
 * Đổi string | ObjectId | document (populate/lean) về chuỗi id.
 * Trả null nếu không xác định được. KHÔNG bao giờ dùng String(object):
 * hai object khác nhau sẽ cùng ra "[object Object]" và bị coi là bằng nhau.
 */
export function toIdString(v: unknown, depth = 0): string | null {
  if (v === null || v === undefined || depth > 3) return null;
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s) return null;
    return HEX24.test(s) ? s.toLowerCase() : s;
  }
  // Phải kiểm TRƯỚC _id: ObjectId của Mongoose có getter _id trả chính nó.
  if (v instanceof Types.ObjectId) return v.toHexString().toLowerCase();
  if (typeof v === 'object') {
    const o = v as { toHexString?: unknown; _id?: unknown };
    if (typeof o.toHexString === 'function') {
      const hex = (o.toHexString as () => unknown).call(v);
      return typeof hex === 'string' ? hex.toLowerCase() : null;
    }
    if ('_id' in o && o._id !== v) return toIdString(o._id, depth + 1);
  }
  return null;
}

/** true khi cả hai khác null và trỏ cùng một id. */
export function sameId(a: unknown, b: unknown): boolean {
  const x = toIdString(a);
  return x !== null && x === toIdString(b);
}

export function toIdSet(
  list: Iterable<unknown> | null | undefined,
): Set<string> {
  const out = new Set<string>();
  if (!list) return out;
  for (const item of list) {
    const id = toIdString(item);
    if (id) out.add(id);
  }
  return out;
}

export function idIn(
  list: Iterable<unknown> | null | undefined,
  id: unknown,
): boolean {
  const target = toIdString(id);
  if (!target || !list) return false;
  for (const item of list) {
    if (toIdString(item) === target) return true;
  }
  return false;
}

/**
 * Các dạng lưu có thể có của một id, để truy vấn KHÔNG ép kiểu (aggregate / collection)
 * khớp được cả dữ liệu cũ lưu chuỗi: `{ field: { $in: idVariants(x) } }`.
 * Rỗng nếu id không hợp lệ (=> $in rỗng => không khớp gì).
 */
export function idVariants(id: unknown): Array<string | Types.ObjectId> {
  const s = toIdString(id);
  if (!s) return [];
  return HEX24.test(s) ? [s, new Types.ObjectId(s)] : [s];
}

/** idVariants cho cả một tập id. */
export function idVariantsOf(
  ids: Iterable<unknown>,
): Array<string | Types.ObjectId> {
  const out: Array<string | Types.ObjectId> = [];
  for (const id of ids) out.push(...idVariants(id));
  return out;
}

export function isObjectIdString(v: unknown): v is string {
  return typeof v === 'string' && HEX24.test(v);
}
