import {
  createParamDecorator,
  type ExecutionContext,
  type PipeTransform,
  type Type as ClassType,
} from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import type { Request, Response } from 'express';
import type { Query } from 'mongoose';
import { AppValidationPipe, emptyToUndefined } from '../validation';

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

/** Danh sách lọc được theo khoảng ngày Việt Nam, tính trọn hai đầu. */
export abstract class DatedPageQueryDto extends PageQueryDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from phải có dạng YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to phải có dạng YYYY-MM-DD' })
  to?: string;
}

export const sortKeys = (...fields: string[]): string[] =>
  fields.flatMap((f) => [f, `-${f}`]);

const hasPage = ({ page }: Request['query']) =>
  page !== undefined && page !== '';

/**
 * Query khi client có gửi `page`; không gửi thì `undefined` và header báo cách gọi cũ sắp bỏ.
 * Lấy query thô vì khi không có `page`, tham số lạ hay sai vẫn phải được bỏ qua như trước.
 */
const RawPageQuery = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => {
    const http = ctx.switchToHttp();
    const { query } = http.getRequest<Request>();
    if (hasPage(query)) return query;
    http.getResponse<Response>().setHeader('X-Deprecated-Unpaged', 'true');
    return undefined;
  },
);

const RawUnpagedQuery = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => {
    const { query } = ctx.switchToHttp().getRequest<Request>();
    return hasPage(query) ? undefined : query;
  },
);

class QueryDtoPipe implements PipeTransform {
  private readonly validation = new AppValidationPipe();

  constructor(private readonly dto: ClassType<unknown>) {}

  transform(query: unknown) {
    return query === undefined
      ? undefined
      : this.validation.transform(query, { type: 'query', metatype: this.dto });
  }
}

/** Tham số controller: `dto` đã kiểm tra nếu gọi theo trang, `undefined` nếu gọi kiểu cũ. */
export const PagedQuery = (dto: ClassType<PageQueryDto>) =>
  RawPageQuery(new QueryDtoPipe(dto));

/** Dùng kèm `PagedQuery` khi cách gọi cũ đã có DTO riêng: `undefined` nếu gọi theo trang. */
export const UnpagedQuery = (dto: ClassType<unknown>) =>
  RawUnpagedQuery(new QueryDtoPipe(dto));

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
