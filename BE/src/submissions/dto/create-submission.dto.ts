import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateBy,
  isURL,
  type ValidationOptions,
} from 'class-validator';
import {
  SUBMISSION_CONTENT_MAX,
  SUBMISSION_MAX_FILES,
} from '../schemas/submission.schema';
import { SUBMISSION_FILE_REF } from '../schemas/submission-file.schema';

const URL_OPTIONS = { protocols: ['http', 'https'], require_protocol: true };

/** Link http(s), hoặc đường dẫn file đã tải lên: /submissions/files/<id>. */
function IsSubmissionFileUrl(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isSubmissionFileUrl',
      validator: {
        validate: (v: unknown) =>
          typeof v === 'string' &&
          v.length <= 2048 &&
          (SUBMISSION_FILE_REF.test(v) || isURL(v, URL_OPTIONS)),
      },
    },
    options,
  );
}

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
  @IsSubmissionFileUrl({ each: true, message: 'Đường dẫn file không hợp lệ' })
  fileUrls?: string[];

  /** Cũ: 1 file. Dùng fileUrls cho client mới. */
  @IsOptional()
  @IsSubmissionFileUrl({ message: 'Đường dẫn file không hợp lệ' })
  fileUrl?: string;
}
