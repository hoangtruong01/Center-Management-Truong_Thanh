import {
  IsArray,
  IsDateString,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsPositive,
} from 'class-validator';
import { AssignmentType } from '../schemas/assignment.schema';

export class CreateAssignmentDto {
  @IsString({ message: 'Tiêu đề phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Vui lòng nhập tiêu đề bài tập' })
  title: string;

  @IsString({ message: 'Mô tả phải là chuỗi ký tự' })
  @IsOptional()
  description?: string;

  @IsMongoId({ message: 'Lớp học không hợp lệ' })
  @IsNotEmpty({ message: 'Vui lòng chọn lớp học' })
  classId: string;

  @IsMongoId({ message: 'Môn học không hợp lệ' })
  @IsOptional()
  subjectId?: string;

  @IsEnum(AssignmentType, {
    message: 'Loại bài không hợp lệ (chỉ nhận assignment hoặc test)',
  })
  @IsNotEmpty({ message: 'Vui lòng chọn loại bài' })
  type: AssignmentType;

  @IsDateString({}, { message: 'Hạn nộp không đúng định dạng ngày giờ' })
  @IsNotEmpty({ message: 'Vui lòng chọn hạn nộp' })
  dueDate: string;

  @IsNumber({}, { message: 'Điểm tối đa phải là số' })
  @IsPositive({ message: 'Điểm tối đa phải lớn hơn 0' })
  @IsNotEmpty({ message: 'Vui lòng nhập điểm tối đa' })
  maxScore: number;

  @IsArray({ message: 'Danh sách tệp đính kèm không hợp lệ' })
  @IsString({ each: true, message: 'Mỗi tệp đính kèm phải là đường dẫn dạng chuỗi' })
  @IsOptional()
  attachments?: string[];
}
