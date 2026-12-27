import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsDateString,
  IsEnum,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { SessionStatus, SessionType } from './create-session.dto';

export class ScheduleQueryDto {
  @IsDateString()
  startDate: string;

  @IsDateString()
  endDate: string;

  @IsOptional()
  @IsString()
  teacherId?: string;

  @IsOptional()
  @IsString()
  classId?: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsEnum(SessionStatus)
  status?: SessionStatus;

  /** Chỉ có tác dụng với admin. */
  @IsOptional()
  @IsString()
  includeArchived?: string;

  @IsOptional()
  @IsString()
  archivedOnly?: string;
}

/** GET /sessions/my-requests: yêu cầu buổi bù / kiểm tra do GV gửi. */
export class MyRequestsQueryDto {
  @IsOptional()
  @IsEnum(SessionStatus)
  status?: SessionStatus;
}

export class GenerateSessionsDto {
  @IsMongoId({ message: 'Lớp không hợp lệ' })
  classId: string;

  @IsDateString()
  startDate: string;

  @IsDateString()
  endDate: string;

  @IsOptional()
  @IsEnum(SessionType)
  type?: SessionType;
}

export class CheckConflictDto {
  /** Admin bắt buộc truyền; giáo viên luôn bị ép về chính mình. */
  @IsOptional()
  @IsMongoId()
  teacherId?: string;

  @IsDateString()
  startTime: string;

  @IsDateString()
  endTime: string;

  @IsOptional()
  @IsMongoId()
  excludeSessionId?: string;

  /**
   * Lớp của buổi đang tạo/duyệt. Có thì kiểm thêm HS của lớp trùng lịch lớp khác
   * (trường studentConflicts); không có thì response giữ nguyên như trước.
   */
  @IsOptional()
  @IsMongoId()
  classId?: string;
}

export class BulkSessionItemDto {
  @IsDateString()
  startTime: string;

  @IsDateString()
  endTime: string;

  @IsOptional()
  @IsEnum(SessionType)
  type?: SessionType;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class BulkCreateSessionsDto {
  @IsMongoId({ message: 'Lớp không hợp lệ' })
  classId: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => BulkSessionItemDto)
  sessions: BulkSessionItemDto[];
}
