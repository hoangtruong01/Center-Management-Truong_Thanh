import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDate,
  IsEnum,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { emptyToUndefined } from '../../common/validation';
import { LeaveReason, LeaveStatus } from '../schemas/leave-request.schema';

export const LEAVE_TEXT_MAX = 500;
/** 14 ngày, mỗi ngày nhiều nhất chừng này buổi của mọi lớp. */
const LESSONS_MAX = 100;

export class LeaveLessonDto {
  @IsMongoId()
  classId: string;

  @Type(() => Date)
  @IsDate()
  startTime: Date;

  @IsOptional()
  @IsMongoId()
  sessionId?: string | null;
}

export class CreateLeaveRequestDto {
  @IsMongoId()
  studentId: string;

  @IsArray()
  @ArrayMaxSize(LESSONS_MAX)
  @ValidateNested({ each: true })
  @Type(() => LeaveLessonDto)
  lessons: LeaveLessonDto[];

  @IsEnum(LeaveReason)
  reason: LeaveReason;

  @IsOptional()
  @IsString()
  @MaxLength(LEAVE_TEXT_MAX)
  note?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsMongoId({ each: true })
  imageIds?: string[];
}

export class RejectLeaveRequestDto {
  @IsOptional()
  @IsString()
  @MaxLength(LEAVE_TEXT_MAX)
  reason?: string;
}

export class LeaveLessonsQueryDto {
  /** Học sinh không gửi thì là chính mình. */
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsMongoId()
  studentId?: string;

  /** YYYY-MM-DD, kiểm trong service để trả mã LEAVE_INVALID_RANGE. */
  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;
}

/** Đã xử lý xong: duyệt, từ chối hoặc huỷ. */
export const LEAVE_LIST_STATUSES = [
  ...Object.values(LeaveStatus),
  'closed',
  'all',
] as const;

export class ListLeaveRequestsDto {
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsMongoId()
  studentId?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsMongoId()
  classId?: string;

  /** Chỉ dùng cho admin; vai trò khác gửi lên thì bỏ qua. */
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsMongoId()
  branchId?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(LEAVE_LIST_STATUSES)
  status?: (typeof LEAVE_LIST_STATUSES)[number];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}
