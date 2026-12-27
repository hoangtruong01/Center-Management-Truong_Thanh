import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApprovalStatus, ApprovalType } from '../schemas/approval-request.schema';

/** Loại yêu cầu trong hàng duyệt chung. Chuyển lớp có màn và API riêng. */
export const QUEUE_TYPES = [
  ApprovalType.Contact,
  ApprovalType.PasswordReset,
  ApprovalType.Register,
] as const;
export type QueueType = (typeof QUEUE_TYPES)[number];

/** Đã xử lý xong: đã đóng, đã duyệt hoặc đã từ chối. */
export const CLOSED_STATUSES = [
  ApprovalStatus.Resolved,
  ApprovalStatus.Approved,
  ApprovalStatus.Rejected,
] as const;

export const QUEUE_STATUSES = [
  ApprovalStatus.Pending,
  ...CLOSED_STATUSES,
  'closed',
  'all',
] as const;

export class ListApprovalsDto {
  /** Một hoặc nhiều loại, cách nhau dấu phẩy. Bỏ trống = tất cả. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean)
      : value,
  )
  @IsArray()
  @ArrayNotEmpty()
  @IsIn(QUEUE_TYPES, { each: true })
  type?: QueueType[];

  @IsOptional()
  @IsIn(QUEUE_STATUSES)
  status?: (typeof QUEUE_STATUSES)[number];

  /** Tìm theo tên, email, số điện thoại, nội dung. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
