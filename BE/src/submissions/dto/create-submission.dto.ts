import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
} from 'class-validator';
import {
  SUBMISSION_CONTENT_MAX,
  SUBMISSION_MAX_FILES,
} from '../schemas/submission.schema';

const URL_OPTIONS = { protocols: ['http', 'https'], require_protocol: true };

/**
 * Bài nộp cần có ít nhất một trong hai: nội dung chữ (content) hoặc file (fileUrls).
 * fileUrl (1 file) vẫn nhận để tương thích client cũ; được gộp vào fileUrls.
 */
export class CreateSubmissionDto {
  @IsMongoId({ message: 'Mã bài tập không hợp lệ' })
  @IsNotEmpty({ message: 'Thiếu mã bài tập' })
  assignmentId: string;

  @IsOptional()
  @IsString({ message: 'Nội dung bài làm phải là chữ' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @MaxLength(SUBMISSION_CONTENT_MAX, {
    message: `Nội dung bài làm tối đa ${SUBMISSION_CONTENT_MAX} ký tự`,
  })
  content?: string;

  @IsOptional()
  @IsArray({ message: 'Danh sách file không hợp lệ' })
  @ArrayMaxSize(SUBMISSION_MAX_FILES, {
    message: `Tối đa ${SUBMISSION_MAX_FILES} file cho một bài nộp`,
  })
  @IsUrl(URL_OPTIONS, { each: true, message: 'Đường dẫn file không hợp lệ' })
  fileUrls?: string[];

  /** Cũ: 1 file. Dùng fileUrls cho client mới. */
  @IsOptional()
  @IsUrl(URL_OPTIONS, { message: 'Đường dẫn file không hợp lệ' })
  fileUrl?: string;
}
