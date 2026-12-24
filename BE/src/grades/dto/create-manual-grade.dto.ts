import {
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { GradeCategory } from '../schemas/grade.schema';

export class CreateManualGradeDto {
  @IsMongoId()
  @IsNotEmpty()
  studentId: string;

  @IsMongoId()
  @IsNotEmpty()
  classId: string;

  @IsMongoId()
  @IsOptional()
  subjectId?: string;

  @IsNumber()
  @Min(0)
  @Max(100)
  @IsNotEmpty()
  score: number;

  // Có trần để 1 điểm không kéo lệch điểm TB của HS (G1-6). Cùng trần với bảng điểm.
  @IsNumber()
  @Min(1)
  @Max(100)
  @IsNotEmpty()
  maxScore: number;

  @IsEnum(GradeCategory)
  @IsNotEmpty()
  category: GradeCategory;

  @IsString()
  @MaxLength(2000)
  @IsOptional()
  feedback?: string;
}
