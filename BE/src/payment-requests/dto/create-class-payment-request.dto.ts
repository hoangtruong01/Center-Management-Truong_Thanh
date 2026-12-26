import {
  IsNotEmpty,
  IsString,
  IsNumber,
  IsOptional,
  IsDateString,
  IsIn,
  IsMongoId,
  Min,
  Max,
  IsInt,
  Length,
  Matches,
} from 'class-validator';
import { Transform } from 'class-transformer';

export const MIN_PAYMENT_AMOUNT = 1_000;
export const MAX_PAYMENT_AMOUNT = 1_000_000_000;

export class CreateClassPaymentRequestDto {
  @IsNotEmpty()
  @IsMongoId()
  classId: string;

  @IsNotEmpty()
  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  /** FIN-03: số tiền nguyên (PayOS từ chối số lẻ). Không truyền thì lấy class.fee (cũng phải hợp lệ). */
  @IsOptional()
  @IsInt({ message: 'Số tiền phải là số nguyên' })
  @Min(MIN_PAYMENT_AMOUNT, { message: 'Số tiền tối thiểu 1.000đ' })
  @Max(MAX_PAYMENT_AMOUNT, { message: 'Số tiền tối đa 1.000.000.000đ' })
  amount?: number;

  /**
   * FIN-03: kỳ thu, vd. "2027-01" hoặc "HK1-2027". Một lớp chỉ có một khoản thu đang hiệu lực
   * cho mỗi kỳ. Đợt này chưa bắt buộc: bỏ trống thì BE lấy YYYY-MM theo dueDate (giờ VN),
   * không có dueDate thì theo ngày tạo.
   */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 30, { message: 'Kỳ thu cần từ 1 đến 30 ký tự' })
  @Matches(/^[\p{L}\p{N}][\p{L}\p{N} ._/-]*$/u, {
    message: 'Kỳ thu chỉ gồm chữ, số, khoảng trắng và . _ / -',
  })
  periodKey?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  expectedCollectionRate?: number; // k in formulas, 0..1

  @IsOptional()
  @IsNumber()
  @Min(0)
  estimatedCost?: number; // C in formulas

  @IsOptional()
  @IsNumber()
  @Min(0)
  minProfitTarget?: number; // Pmin in formulas

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  scholarshipCapPercent?: number; // Cap scholarship ratio in %

  @IsOptional()
  @IsString()
  @IsIn(['block', 'request_exception'])
  capExceedPolicy?: 'block' | 'request_exception';

  @IsOptional()
  @IsString()
  capExceedReason?: string;
}
