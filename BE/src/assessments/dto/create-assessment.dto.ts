import {
  IsDateString,
  IsEnum,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export enum AssessmentType {
  Assignment = 'assignment',
  Test = 'test',
}

export class CreateAssessmentDto {
  @IsMongoId()
  classId: string;

  @IsMongoId()
  studentId: string;

  @IsString()
  @MaxLength(200)
  title: string;

  @IsEnum(AssessmentType)
  type: AssessmentType;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  score?: number;

  // Có trần để 1 bản ghi không kéo lệch điểm trên dashboard (cùng trần với điểm/bảng điểm).
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(100)
  maxScore?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  weight?: number;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsDateString()
  submittedAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  feedback?: string;
}
