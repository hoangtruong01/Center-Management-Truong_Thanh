import {
  ArrayMaxSize,
  IsArray,
  IsDate,
  IsEnum,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';

/** "" = tất cả cơ sở (web gửi chuỗi rỗng khi chọn "Tất cả"). */
const notEmpty = (_: unknown, v: unknown) =>
  v !== '' && v !== undefined && v !== null;

export class CreateEvaluationPeriodDto {
  @IsString()
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @Type(() => Date)
  @IsDate()
  startDate: Date;

  @Type(() => Date)
  @IsDate()
  endDate: Date;

  @IsOptional()
  @ValidateIf(notEmpty)
  @IsMongoId()
  branchId?: string; // Để trống = tất cả cơ sở

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsMongoId({ each: true })
  classIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsMongoId({ each: true })
  teacherIds?: string[];

  @IsOptional()
  @IsEnum(['draft', 'active', 'closed'])
  status?: 'draft' | 'active' | 'closed';
}

export class UpdateEvaluationPeriodDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  startDate?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  endDate?: Date;

  @IsOptional()
  @ValidateIf(notEmpty)
  @IsMongoId()
  branchId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsMongoId({ each: true })
  classIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsMongoId({ each: true })
  teacherIds?: string[];

  @IsOptional()
  @IsEnum(['draft', 'active', 'closed'])
  status?: 'draft' | 'active' | 'closed';
}
