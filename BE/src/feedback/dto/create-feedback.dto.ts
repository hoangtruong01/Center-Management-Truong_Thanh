import {
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
  IsEnum,
  IsMongoId,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';

export class EvaluationCriteriaDto {
  @IsNumber()
  @Min(1)
  @Max(5)
  teachingQuality: number;

  @IsNumber()
  @Min(1)
  @Max(5)
  communication: number;

  @IsNumber()
  @Min(1)
  @Max(5)
  punctuality: number;

  @IsNumber()
  @Min(1)
  @Max(5)
  materialPreparation: number;

  @IsNumber()
  @Min(1)
  @Max(5)
  studentInteraction: number;
}

export class CreateFeedbackDto {
  @IsMongoId()
  teacherId: string;

  /** HS: lớp có GV này dạy và HS đang học. Bỏ trống thì server tự chọn nếu chỉ có 1 lớp hợp lệ. */
  @IsOptional()
  @IsMongoId()
  classId?: string;

  /** HS: bắt buộc, đợt đang mở và áp dụng cho lớp đó (G5b-6). */
  @IsOptional()
  @IsMongoId()
  evaluationPeriodId?: string;

  @IsNumber()
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => EvaluationCriteriaDto)
  criteria?: EvaluationCriteriaDto;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;

  @IsOptional()
  @IsBoolean()
  anonymous?: boolean;

  @IsOptional()
  @IsEnum(['draft', 'submitted'])
  status?: 'draft' | 'submitted';
}
