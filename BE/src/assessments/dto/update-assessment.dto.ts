import { OmitType, PartialType } from '@nestjs/mapped-types';
import { CreateAssessmentDto } from './create-assessment.dto';

/** Không cho đổi học sinh hay lớp của đánh giá đã có (G1-5). Gửi 2 field này => 400. */
export class UpdateAssessmentDto extends PartialType(
  OmitType(CreateAssessmentDto, ['classId', 'studentId'] as const),
) {}
