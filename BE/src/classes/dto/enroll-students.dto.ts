import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  LEAVE_ACTIONS,
  type LeaveAction,
} from '../../payment-requests/enrollment-charges.service';
import {
  MID_TERM_FEE_POLICIES,
  type MidTermFeePolicy,
} from '../schemas/class.schema';
import {
  LEAVE_REASONS,
  type LeaveReason,
} from '../schemas/enrollment-history.schema';

export const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

/** Ngày kiểu YYYY-MM-DD. Ngày không có thật được kiểm trong service. */
export const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** POST /classes/:id/students */
export class AddStudentDto {
  @IsMongoId({ message: 'Học sinh không hợp lệ' })
  studentId: string;

  /** Đổi cách tính học phí tháng này riêng cho em. Bỏ trống thì theo lớp. */
  @IsOptional()
  @IsIn(MID_TERM_FEE_POLICIES, { message: 'Cách tính học phí không hợp lệ' })
  feePolicy?: MidTermFeePolicy;
}

/** GET /classes/:id/students/:studentId/fee-preview */
export class FeePreviewQueryDto {
  @Transform(trimmed)
  @IsOptional()
  @IsIn(MID_TERM_FEE_POLICIES, { message: 'Cách tính học phí không hợp lệ' })
  policy?: MidTermFeePolicy;
}

/** GET /classes/:id/students/:studentId/leave-preview */
export class LeavePreviewQueryDto {
  @Transform(trimmed)
  @IsOptional()
  @Matches(DATE_KEY, { message: 'Ngày rời lớp không hợp lệ' })
  leftAt?: string;
}

export class LeaveChargeDto {
  @IsMongoId({ message: 'Khoản thu không hợp lệ' })
  studentPaymentRequestId: string;

  @IsIn(LEAVE_ACTIONS, { message: 'Cách xử lý khoản thu không hợp lệ' })
  action: LeaveAction;

  /** `finalAmount` admin đang thấy. Khác số hiện tại thì trả 409 CHARGE_CHANGED. */
  @IsOptional()
  @IsInt({ message: 'expectedAmount phải là số nguyên' })
  @Min(0)
  expectedAmount?: number;
}

/** POST /classes/:id/students/:studentId/leave */
export class LeaveClassDto {
  @Matches(DATE_KEY, { message: 'Ngày rời lớp không hợp lệ' })
  leftAt: string;

  @IsIn(LEAVE_REASONS, { message: 'Vui lòng chọn lý do' })
  reason: LeaveReason;

  @Transform(trimmed)
  @ValidateIf(
    (dto: LeaveClassDto) => dto.reason === 'other' || dto.note != null,
  )
  @IsString({ message: 'Vui lòng ghi rõ lý do' })
  @MinLength(5, { message: 'Lý do cần từ 5 ký tự' })
  @MaxLength(500, { message: 'Lý do tối đa 500 ký tự' })
  note?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => LeaveChargeDto)
  charges?: LeaveChargeDto[];
}

/** POST /classes/:id/students/bulk */
export class AddStudentsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsMongoId({ each: true, message: 'Học sinh không hợp lệ' })
  studentIds: string[];
}
