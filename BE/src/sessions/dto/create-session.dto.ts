import {
  IsDateString,
  IsEnum,
  IsMongoId,
  IsOptional,
  IsString,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { emptyToUndefined } from '../../common/validation';
import { toSubjectName } from '../../common/subject-codes';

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
  @IsMongoId({ message: 'Lớp không hợp lệ' })
  classId?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsMongoId({ message: 'Giáo viên không hợp lệ' })
  teacherId?: string;

  @IsOptional()
  @Transform(toSubjectName)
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
  @IsEnum(SessionType, { message: 'Loại buổi học không hợp lệ' })
  type?: SessionType;

  @IsOptional()
  @IsString()
  note?: string;

  /**
   * Buổi gốc mà buổi này học bù. Phải cùng lớp và đã huỷ hoặc đã qua,
   * không thì 400 SESSION_INVALID_ORIGINAL. Gửi kèm mà không có type thì type = "makeup".
   */
  @IsOptional()
  @IsMongoId({ message: 'Buổi gốc không hợp lệ' })
  originalSessionId?: string;
}
