import {
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export const GRADE_FEEDBACK_MAX = 2000;

/** Chấm lần đầu hoặc chấm lại cùng một bài nộp. */
export class GradeAssignmentDto {
  @IsMongoId({ message: 'Mã bài nộp không hợp lệ' })
  @IsNotEmpty({ message: 'Thiếu mã bài nộp' })
  submissionId: string;

  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Điểm phải là số (tối đa 2 chữ số thập phân)' })
  @Min(0, { message: 'Điểm không được âm' })
  @IsNotEmpty({ message: 'Thiếu điểm' })
  score: number;

  /** Không gửi: giữ nhận xét cũ khi chấm lại. Chuỗi rỗng: xoá nhận xét. */
  @IsString({ message: 'Nhận xét phải là chữ' })
  @MaxLength(GRADE_FEEDBACK_MAX, {
    message: `Nhận xét tối đa ${GRADE_FEEDBACK_MAX} ký tự`,
  })
  @IsOptional()
  feedback?: string;
}
