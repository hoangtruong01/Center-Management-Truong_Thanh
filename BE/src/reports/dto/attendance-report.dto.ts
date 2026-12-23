import { IsMongoId, IsOptional, Matches } from 'class-validator';

export class AttendanceReportQueryDto {
  @IsMongoId()
  classId: string;

  /** "YYYY-MM" theo giờ VN. Bỏ trống = tháng hiện tại. */
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month phải có dạng YYYY-MM' })
  month?: string;
}
