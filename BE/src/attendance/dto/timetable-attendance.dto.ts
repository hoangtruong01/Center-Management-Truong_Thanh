import {
  IsEnum,
  IsOptional,
  IsString,
  IsDateString,
  IsArray,
  ArrayMaxSize,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { AttendanceStatus } from './create-attendance.dto';

export class StudentAttendanceRecord {
  @IsString()
  studentId: string;

  @IsEnum(AttendanceStatus)
  status: AttendanceStatus;
}

export class TimetableAttendanceDto {
  @IsString()
  classId: string;

  @IsDateString()
  date: string;

  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => StudentAttendanceRecord)
  records: StudentAttendanceRecord[];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;

  /**
   * Giờ bắt đầu buổi "HH:mm" theo giờ VN (tuỳ chọn), để phân biệt khi 1 ngày có nhiều buổi.
   * Cố ý KHÔNG validate định dạng: giờ sai/không khớp thì server tự đoán theo ngày
   * thay vì trả 4xx (hàng đợi offline của mobile coi 4xx là bị từ chối và bỏ dữ liệu).
   */
  @IsOptional()
  @IsString()
  startTime?: string;
}

/** Cách server chọn buổi học cho một lần điểm danh theo thời khoá biểu. */
export type TimetableMatchedBy = 'exact' | 'fallback' | 'ambiguous';
