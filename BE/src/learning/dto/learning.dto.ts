import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  DATE_KEY,
  LeaveChargeDto,
  trimmed,
} from '../../classes/dto/enroll-students.dto';
import {
  LEAVE_REASONS,
  type LeaveReason,
} from '../../classes/schemas/enrollment-history.schema';
import {
  LEARNING_STATUSES,
  type LearningStatus,
} from '../../users/schemas/user.schema';

const needsReason = (dto: ChangeLearningStatusDto) =>
  dto.status === 'paused' || dto.status === 'left' || dto.reason != null;

/** PATCH /users/:id/learning-status */
export class ChangeLearningStatusDto {
  @IsIn(LEARNING_STATUSES, { message: 'Trạng thái học tập không hợp lệ' })
  status: LearningStatus;

  @Matches(DATE_KEY, { message: 'Ngày áp dụng không hợp lệ' })
  effectiveAt: string;

  /** Chỉ dùng cho bảo lưu. */
  @ValidateIf(
    (dto: ChangeLearningStatusDto) =>
      dto.status === 'paused' || dto.expectedReturnAt != null,
  )
  @Matches(DATE_KEY, { message: 'Vui lòng chọn ngày dự kiến học lại' })
  expectedReturnAt?: string;

  @ValidateIf(needsReason)
  @IsIn(LEAVE_REASONS, { message: 'Vui lòng chọn lý do' })
  reason?: LeaveReason;

  @Transform(trimmed)
  @ValidateIf(
    (dto: ChangeLearningStatusDto) =>
      dto.reason === 'other' || dto.note != null,
  )
  @IsString({ message: 'Vui lòng ghi rõ lý do' })
  @MinLength(5, { message: 'Lý do cần từ 5 ký tự' })
  @MaxLength(500, { message: 'Lý do tối đa 500 ký tự' })
  note?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => LeaveChargeDto)
  charges?: LeaveChargeDto[];
}
