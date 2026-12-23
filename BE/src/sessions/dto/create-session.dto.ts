import {
  IsDateString,
  IsEnum,
  IsMongoId,
  IsOptional,
  IsString,
} from 'class-validator';
import { Transform } from 'class-transformer';

/** Web gửi "" khi ô chọn để trống: coi như không gửi (tránh 500 khi lưu và 403 với GV). */
const emptyToUndefined = ({ value }: { value: unknown }) =>
  value === '' ? undefined : value;

export enum SessionStatus {
  Pending = 'pending',
  Approved = 'approved',
  Cancelled = 'cancelled',
}

export enum SessionType {
  Regular = 'regular',
  Makeup = 'makeup',
  Exam = 'exam',
}

export class CreateSessionDto {
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  classId?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  teacherId?: string;

  @IsOptional()
  @IsString()
  subject?: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  room?: string;

  @IsDateString()
  startTime: string;

  @IsDateString()
  endTime: string;

  @IsOptional()
  @IsEnum(SessionType)
  type?: SessionType;

  @IsOptional()
  @IsString()
  note?: string;

  /**
   * Buổi gốc mà buổi này học bù. Phải cùng lớp và đã huỷ hoặc đã qua,
   * không thì 400 SESSION_INVALID_ORIGINAL. Gửi kèm mà không có type thì type = "makeup".
   */
  @IsOptional()
  @IsMongoId()
  originalSessionId?: string;
}
