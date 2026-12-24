import { IsIn, IsMongoId, IsOptional, Matches } from 'class-validator';

export const TUITION_DEBT_STATUSES = ['all', 'unpaid', 'overdue', 'paid'] as const;
export type TuitionDebtStatusFilter = (typeof TUITION_DEBT_STATUSES)[number];

const DATE_KEY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** GET /reports/tuition-debt.xlsx */
export class TuitionDebtReportQueryDto {
  /** Bỏ trống = tất cả cơ sở. */
  @IsOptional()
  @IsMongoId({ message: 'Cơ sở không hợp lệ' })
  branchId?: string;

  @IsOptional()
  @IsMongoId({ message: 'Lớp không hợp lệ' })
  classId?: string;

  /** all = tất cả, unpaid = còn nợ, overdue = quá hạn, paid = đã đóng. */
  @IsOptional()
  @IsIn(TUITION_DEBT_STATUSES, {
    message: 'Trạng thái chỉ nhận all, unpaid, overdue hoặc paid',
  })
  status?: TuitionDebtStatusFilter;

  /** Hạn nộp từ ngày (YYYY-MM-DD, giờ VN). */
  @IsOptional()
  @Matches(DATE_KEY, { message: 'Hạn nộp từ ngày phải có dạng YYYY-MM-DD' })
  dueFrom?: string;

  /** Hạn nộp đến ngày (YYYY-MM-DD, giờ VN), tính cả ngày này. */
  @IsOptional()
  @Matches(DATE_KEY, { message: 'Hạn nộp đến ngày phải có dạng YYYY-MM-DD' })
  dueTo?: string;
}
