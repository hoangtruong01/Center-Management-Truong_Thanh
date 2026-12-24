import { IsMongoId, IsNotEmpty } from 'class-validator';

/** Trường chữ đi kèm file trong multipart/form-data. */
export class UploadSubmissionFileDto {
  @IsMongoId({ message: 'Mã bài tập không hợp lệ' })
  @IsNotEmpty({ message: 'Thiếu mã bài tập' })
  assignmentId: string;
}
