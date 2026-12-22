/**
 * Duyệt schema Mongoose để tìm field tham chiếu (ObjectId) và đổi giá trị lưu dạng chuỗi hex
 * sang ObjectId (BE-15). Đi vào field lồng nhau, mảng ObjectId, mảng tài liệu con và tài liệu con.
 */
import { Types, type Schema, type SchemaType } from 'mongoose';

const HEX24 = /^[0-9a-fA-F]{24}$/;
/** Tên field có dạng ...Id / ...Ids (classId, studentIds, approvedById...). */
const ID_NAME = /(^|\.)[a-zA-Z0-9]*Ids?$/;

type AnySchemaType = SchemaType & {
  instance: string;
  schema?: Schema;
  caster?: { instance?: string };
  embeddedSchemaType?: { instance?: string };
};

function elementInstance(st: AnySchemaType): string | undefined {
  return st.embeddedSchemaType?.instance ?? st.caster?.instance;
}

/**
 * Các path tham chiếu đang bị khai báo thành Mixed (lỗi @Prop({ type: Types.ObjectId })):
 * tên ...Id/...Ids, hoặc có khai báo ref (vd exceptionApprovedBy: { ref: 'User' }).
 */
export function findMixedIdPaths(schema: Schema, prefix = ''): string[] {
  const out: string[] = [];
  schema.eachPath((path, raw) => {
    const st = raw as AnySchemaType & { options?: { ref?: unknown } };
    const full = prefix + path;
    if (st.instance === 'Mixed' && (ID_NAME.test(full) || st.options?.ref)) {
      out.push(full);
    }
    if (
      st.instance === 'Array' &&
      elementInstance(st) === 'Mixed' &&
      ID_NAME.test(full)
    ) {
      out.push(`${full}[]`);
    }
    if (st.schema) out.push(...findMixedIdPaths(st.schema, `${full}.`));
  });
  return out;
}

/**
 * Các path ObjectId để lọc bản ghi còn lưu chuỗi bằng { path: { $type: 'string' } }
 * (với mảng, điều kiện khớp khi có ít nhất 1 phần tử là chuỗi).
 */
export function objectIdQueryPaths(schema: Schema, prefix = ''): string[] {
  const out: string[] = [];
  schema.eachPath((path, raw) => {
    if (path === '_id' && prefix === '') return;
    const st = raw as AnySchemaType;
    const full = prefix + path;
    if (st.instance === 'ObjectId') out.push(full);
    else if (
      st.instance === 'Array' &&
      !st.schema &&
      elementInstance(st) === 'ObjectId'
    ) {
      out.push(full);
    }
    if (st.schema) out.push(...objectIdQueryPaths(st.schema, `${full}.`));
  });
  return out;
}

/** Lấy mọi giá trị tại path, đi xuyên qua mảng (vd "items.productId"). */
function collectValues(value: unknown, keys: string[]): unknown[] {
  if (Array.isArray(value)) return value.flatMap((v) => collectValues(v, keys));
  if (keys.length === 0) return [value];
  if (!value || typeof value !== 'object') return [];
  return collectValues(
    (value as Record<string, unknown>)[keys[0]],
    keys.slice(1),
  );
}

/**
 * Field tham chiếu đang chứa chuỗi KHÔNG phải ObjectId hợp lệ (vd "ALL", "", "undefined").
 * Không đổi được tự động; cần người xem xử lý trước khi app đọc/ghi lại bản ghi đó.
 */
export function invalidRefPaths(
  doc: Record<string, unknown>,
  schema: Schema,
): string[] {
  return objectIdQueryPaths(schema).filter((p) =>
    collectValues(doc, p.split('.')).some(
      (v) => typeof v === 'string' && !HEX24.test(v),
    ),
  );
}

const toObjectId = (v: unknown): unknown =>
  typeof v === 'string' && HEX24.test(v) ? new Types.ObjectId(v) : v;

/** Đổi giá trị theo kiểu khai báo; trả về [giá trị mới, có thay đổi không]. */
function convertValue(value: unknown, st: AnySchemaType): [unknown, boolean] {
  if (value === null || value === undefined) return [value, false];

  if (st.instance === 'ObjectId') {
    const next = toObjectId(value);
    return [next, next !== value];
  }

  if (st.instance === 'Array' && Array.isArray(value)) {
    let changed = false;
    let next: unknown[];
    if (st.schema) {
      next = value.map((el) => {
        if (!el || typeof el !== 'object') return el;
        const [doc, c] = convertDocument(
          el as Record<string, unknown>,
          st.schema!,
        );
        changed ||= c;
        return doc;
      });
    } else if (elementInstance(st) === 'ObjectId') {
      next = value.map((el) => {
        const n = toObjectId(el);
        if (n !== el) changed = true;
        return n;
      });
    } else {
      return [value, false];
    }
    return [changed ? next : value, changed];
  }

  if (st.schema && typeof value === 'object') {
    return convertDocument(value as Record<string, unknown>, st.schema);
  }
  return [value, false];
}

function getPath(doc: Record<string, unknown>, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (acc, key) =>
        acc && typeof acc === 'object'
          ? (acc as Record<string, unknown>)[key]
          : undefined,
      doc,
    );
}

/** Gán giá trị theo path có dấu chấm, sao chép từng tầng (không sửa object gốc). */
function setPathImmutable(
  doc: Record<string, unknown>,
  path: string,
  value: unknown,
): Record<string, unknown> {
  const [head, ...rest] = path.split('.');
  if (rest.length === 0) return { ...doc, [head]: value };
  const child = doc[head];
  if (!child || typeof child !== 'object') return doc;
  return {
    ...doc,
    [head]: setPathImmutable(
      child as Record<string, unknown>,
      rest.join('.'),
      value,
    ),
  };
}

/** Đổi mọi tham chiếu dạng chuỗi trong 1 tài liệu (bản sao), kể cả trong tài liệu con. */
export function convertDocument(
  doc: Record<string, unknown>,
  schema: Schema,
): [Record<string, unknown>, boolean] {
  let copy = doc;
  let changed = false;
  schema.eachPath((path, raw) => {
    if (path === '_id') return;
    const [next, c] = convertValue(getPath(copy, path), raw as AnySchemaType);
    if (c) {
      copy = setPathImmutable(copy, path, next);
      changed = true;
    }
  });
  return [copy, changed];
}

/**
 * Tính $set cho 1 tài liệu: mỗi path cấp ngoài (hoặc path lồng nhau) có giá trị đổi kiểu.
 * Trả về object rỗng nếu không có gì cần đổi. Kèm danh sách path đã đổi để báo cáo.
 */
export function refUpdatesFor(
  doc: Record<string, unknown>,
  schema: Schema,
): { $set: Record<string, unknown>; paths: string[] } {
  const $set: Record<string, unknown> = {};
  const paths: string[] = [];
  schema.eachPath((path, raw) => {
    if (path === '_id') return;
    const [next, changed] = convertValue(
      getPath(doc, path),
      raw as AnySchemaType,
    );
    if (changed) {
      $set[path] = next;
      paths.push(path);
    }
  });
  return { $set, paths };
}
