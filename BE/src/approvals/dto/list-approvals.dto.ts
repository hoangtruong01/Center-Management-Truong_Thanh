import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { emptyToUndefined } from '../../common/validation';
import { ApprovalStatus, ApprovalType } from '../schemas/approval-request.schema';

/** Loại yêu cầu trong hàng duyệt chung. Chuyển lớp có màn và API riêng. */
export const QUEUE_TYPES = [
  ApprovalType.Contact,
  ApprovalType.PasswordReset,
  ApprovalType.Register,
] as const;
export type QueueType = (typeof QUEUE_TYPES)[number];

/** Đơn xin nghỉ lưu ở bộ dữ liệu riêng, chỉ trả khi `type` có ghi: client cũ không biết loại này. */
export const LEAVE_QUEUE_TYPE = 'leave_request';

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
  /** Một hoặc nhiều loại, cách nhau dấu phẩy. Bỏ trống = tất cả trừ đơn xin nghỉ. */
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
  @IsIn([...QUEUE_TYPES, LEAVE_QUEUE_TYPE], { each: true })
  type?: Array<QueueType | typeof LEAVE_QUEUE_TYPE>;

  @IsOptional()
  @IsIn(QUEUE_STATUSES)
  status?: (typeof QUEUE_STATUSES)[number];

  /** Cơ sở của tài khoản, hoặc của lớp nếu là đơn xin nghỉ. */
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsMongoId()
  branchId?: string;

  /** Chỉ đơn xin nghỉ có lớp: lọc theo lớp thì các loại khác không hiện. */
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsMongoId()
  classId?: string;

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
