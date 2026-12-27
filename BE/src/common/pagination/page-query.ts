import {
  createParamDecorator,
  type ExecutionContext,
  type PipeTransform,
  type Type as ClassType,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import type { Request, Response } from 'express';
import type { Query } from 'mongoose';
import { AppValidationPipe } from '../validation';

/** Cỡ trang mặc định và tối đa của danh sách chia theo số trang. */
export const PAGE_LIMIT = 50;
export const PAGE_LIMIT_MAX = 200;

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

/** Lớp con khai báo `sort` bằng `@IsIn(sortKeys(...))` và bộ lọc riêng của danh sách. */
export abstract class PageQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PAGE_LIMIT_MAX)
  limit: number = PAGE_LIMIT;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  /** Tên trường, thêm dấu trừ phía trước là giảm dần. */
  abstract sort: string;
}

export const sortKeys = (...fields: string[]): string[] =>
  fields.flatMap((f) => [f, `-${f}`]);

/**
 * Query khi client có gửi `page`; không gửi thì `undefined` và header báo cách gọi cũ sắp bỏ.
 * Lấy query thô vì khi không có `page`, tham số lạ hay sai vẫn phải được bỏ qua như trước.
 */
const RawPageQuery = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => {
    const http = ctx.switchToHttp();
    const { query } = http.getRequest<Request>();
    if (query.page !== undefined && query.page !== '') return query;
    http.getResponse<Response>().setHeader('X-Deprecated-Unpaged', 'true');
    return undefined;
  },
);

class PageQueryPipe implements PipeTransform {
  private readonly validation = new AppValidationPipe();

  constructor(private readonly dto: ClassType<PageQueryDto>) {}

  transform(query: unknown) {
    return query === undefined
      ? undefined
      : this.validation.transform(query, { type: 'query', metatype: this.dto });
  }
}

/** Tham số controller: `dto` đã kiểm tra nếu gọi theo trang, `undefined` nếu gọi kiểu cũ. */
export const PagedQuery = (dto: ClassType<PageQueryDto>) =>
  RawPageQuery(new PageQueryPipe(dto));

export const emptyPage = ({ page, limit }: PageQueryDto): Page<never> => ({
  items: [],
  total: 0,
  page,
  limit,
});

/** Chạy `query` theo trang. `_id` đi kèm khoá sắp xếp để hai trang không trùng hay sót bản ghi. */
export async function paginate<T>(
  query: Query<T[], unknown>,
  { page, limit, sort }: PageQueryDto,
): Promise<Page<T>> {
  const direction = sort.startsWith('-') ? -1 : 1;
  const field = sort.replace('-', '');
  const count = query.model.countDocuments(query.getFilter());
  query
    .sort({ [field]: direction, _id: direction })
    .skip((page - 1) * limit)
    .limit(limit);
  // Không có collation thì "Đ" và chữ có dấu xếp sau "Z".
  if (field === 'name') query.collation({ locale: 'vi' });
  const [items, total] = await Promise.all([query.exec(), count.exec()]);
  return { items, total, page, limit };
}
