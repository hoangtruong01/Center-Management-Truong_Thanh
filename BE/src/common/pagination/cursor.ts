import { Transform, Type } from 'class-transformer';
import { IsInstance, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Types } from 'mongoose';

/** Cỡ trang mặc định và tối đa của danh sách tải theo con trỏ. */
export const PAGE_SIZE = 30;
export const PAGE_SIZE_MAX = 100;
/** Client cũ không gửi `limit`, `before`: nhận mảng, tối đa bấy nhiêu bản mới nhất. */
export const UNPAGED_MAX = 100;

/**
 * Vị trí trong danh sách xếp mới nhất trước: "<createdAt ISO>_<id>". Có id vì nhiều bản ghi có thể
 * được tạo trong cùng một mili giây. Chỉ có thời gian cũng nhận (lấy các bản cũ hơn hẳn).
 */
export class Cursor {
  constructor(
    readonly at: Date,
    readonly id?: Types.ObjectId,
  ) {}

  static parse(value: unknown): unknown {
    if (typeof value !== 'string') return value;
    const [time, id, ...rest] = value.split('_');
    const at = new Date(time);
    if (Number.isNaN(at.getTime()) || rest.length > 0) return value;
    if (id === undefined) return new Cursor(at);
    return /^[a-f\d]{24}$/i.test(id)
      ? new Cursor(at, new Types.ObjectId(id))
      : value;
  }
}

export class CursorPageDto {
  /** `nextCursor` của trang trước. */
  @IsOptional()
  @Transform(({ value }) => Cursor.parse(value))
  @IsInstance(Cursor, { message: 'before không hợp lệ' })
  before?: Cursor;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PAGE_SIZE_MAX)
  limit?: number;
}

/** `null` = hết danh sách. */
export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

export const NEWEST_FIRST = { createdAt: -1, _id: -1 } as const;

/** Điều kiện "cũ hơn con trỏ". Đặt trong từng nhánh của `$or` thì mới dùng được index. */
export function olderThan(cursor?: Cursor): Record<string, unknown> {
  if (!cursor) return {};
  if (!cursor.id) return { createdAt: { $lt: cursor.at } };
  return {
    createdAt: { $lte: cursor.at },
    $nor: [{ createdAt: cursor.at, _id: { $gte: cursor.id } }],
  };
}

export const isPaged = (query: CursorPageDto): boolean =>
  query.limit !== undefined || query.before !== undefined;

export const pageSizeOf = (query: CursorPageDto): number =>
  query.limit ?? (isPaged(query) ? PAGE_SIZE : UNPAGED_MAX);

/** `rows` xếp mới nhất trước và lấy dư một bản để biết còn trang sau hay không. */
export function toPage<T extends { _id: unknown }>(
  rows: T[],
  size: number,
): CursorPage<T> {
  const items = rows.slice(0, size);
  const last = items[items.length - 1] as
    | (T & { createdAt?: Date })
    | undefined;
  return {
    items,
    nextCursor:
      rows.length > size && last?.createdAt
        ? `${last.createdAt.toISOString()}_${String(last._id)}`
        : null,
  };
}
