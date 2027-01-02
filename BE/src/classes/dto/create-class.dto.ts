import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { emptyToUndefined } from '../../common/validation';
import { toSubjectName } from '../../common/subject-codes';

import {
  MID_TERM_FEE_POLICIES,
  type MidTermFeePolicy,
} from '../schemas/class.schema';

export const CLASS_STATUSES = ['active', 'inactive', 'completed'] as const;
export type ClassStatus = (typeof CLASS_STATUSES)[number];

class ScheduleItemDto {
  @IsNumber()
  dayOfWeek: number;

  @IsString()
  startTime: string;

  @IsString()
  endTime: string;

  @IsOptional()
  @IsString()
  room?: string;
}

export class CreateClassDto {
  @IsString()
  name: string;

  @IsOptional()
  @Transform(toSubjectName)
  @IsString()
  subject?: string;

  @IsOptional()
  @IsString()
  grade?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsMongoId({ message: 'Giáo viên không hợp lệ' })
  teacherId?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsMongoId({ message: 'Cơ sở không hợp lệ' })
  branchId?: string;

  @IsOptional()
  @IsNumber()
  maxStudents?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ScheduleItemDto)
  schedule?: ScheduleItemDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500, { message: 'Tối đa 500 học sinh mỗi lần' })
  @IsMongoId({ each: true, message: 'Học sinh không hợp lệ' })
  studentIds?: string[];

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @Transform(({ value }: { value: unknown }) => value ?? undefined)
  @IsOptional()
  @IsIn(CLASS_STATUSES, { message: 'Trạng thái lớp không hợp lệ' })
  status?: ClassStatus;

  /** FIN-05: học phí tháng đang học khi em vào lớp giữa tháng. */
  @Transform(({ value }: { value: unknown }) => value ?? undefined)
  @IsOptional()
  @IsIn(MID_TERM_FEE_POLICIES, { message: 'Cách tính học phí không hợp lệ' })
  midTermFeePolicy?: MidTermFeePolicy;
}
