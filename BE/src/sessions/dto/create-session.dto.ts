import {
  IsDateString,
  IsEnum,
  IsMongoId,
  IsOptional,
  IsString,
} from 'class-validator';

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
  @IsOptional()
  @IsString()
  classId?: string;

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
