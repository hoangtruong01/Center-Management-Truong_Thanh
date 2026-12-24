import { Transform } from 'class-transformer';
import { IsMongoId, IsString, Length, Matches } from 'class-validator';

/**
 * POST /sessions/skip-occurrence (chỉ admin): cho lớp nghỉ 1 buổi trong lịch cố định.
 * date + startTime hiểu theo giờ VN và phải khớp một ô trong class.schedule.
 */
export class SkipOccurrenceDto {
  @IsMongoId({ message: 'classId không hợp lệ' })
  classId: string;

  /** Ngày theo giờ VN, "YYYY-MM-DD". */
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date phải có dạng YYYY-MM-DD' })
  date: string;

  /** Giờ bắt đầu theo lịch cố định, "HH:mm". */
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'startTime phải có dạng HH:mm' })
  startTime: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Cần nhập lý do nghỉ' })
  @Length(1, 200, { message: 'Lý do nghỉ dài 1–200 ký tự' })
  reason: string;
}
