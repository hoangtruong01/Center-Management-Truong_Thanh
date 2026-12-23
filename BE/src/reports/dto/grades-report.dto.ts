import { IsMongoId, IsOptional, Matches } from 'class-validator';

const DATE_KEY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** GET /reports/grades.xlsx */
export class GradesReportQueryDto {
  @IsMongoId({ message: 'Lớp không hợp lệ' })
  classId: string;

  /** Ngày chấm từ (YYYY-MM-DD, giờ VN). Bỏ trống = từ đầu. */
  @IsOptional()
  @Matches(DATE_KEY, { message: 'Ngày chấm từ phải có dạng YYYY-MM-DD' })
  from?: string;

  /** Ngày chấm đến (YYYY-MM-DD, giờ VN), tính cả ngày này. Bỏ trống = đến nay. */
  @IsOptional()
  @Matches(DATE_KEY, { message: 'Ngày chấm đến phải có dạng YYYY-MM-DD' })
  to?: string;
}
