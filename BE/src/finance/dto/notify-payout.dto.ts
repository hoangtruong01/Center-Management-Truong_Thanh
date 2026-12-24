import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsInt, IsMongoId, IsOptional, Max, Min } from 'class-validator';

/** Trần mỗi lần báo lương (1 GV, 1 lớp, 1 đợt), để chặn nhập nhầm thừa số 0. */
export const PAYOUT_AMOUNT_MAX = 500_000_000;
export const PAYOUT_BLOCK_MAX = 1000;

/** POST /admin/finance/payroll/payout */
export class NotifyPayoutDto {
  @ApiProperty({ description: 'ID giáo viên' })
  @IsMongoId({ message: 'Mã giáo viên không hợp lệ' })
  teacherId: string;

  @ApiProperty({ description: 'ID lớp học' })
  @IsMongoId({ message: 'Mã lớp học không hợp lệ' })
  classId: string;

  @ApiProperty({ description: 'Đợt lương (từ 1)', minimum: 1, maximum: PAYOUT_BLOCK_MAX })
  @Max(PAYOUT_BLOCK_MAX, { message: `Đợt lương không được lớn hơn ${PAYOUT_BLOCK_MAX}` })
  @Min(1, { message: 'Đợt lương phải từ 1 trở lên' })
  @IsInt({ message: 'Đợt lương phải là số nguyên' })
  blockNumber: number;

  @ApiProperty({ description: 'Số tiền (VNĐ, số nguyên dương)', maximum: PAYOUT_AMOUNT_MAX })
  // class-validator báo lỗi từ decorator dưới cùng lên: để IsInt dưới cùng thì giá trị
  // không phải số báo "phải là số nguyên" trước.
  @Max(PAYOUT_AMOUNT_MAX, {
    message: `Số tiền không được vượt quá ${PAYOUT_AMOUNT_MAX.toLocaleString('vi-VN')} VNĐ`,
  })
  @Min(1, { message: 'Số tiền phải lớn hơn 0' })
  @IsInt({ message: 'Số tiền phải là số nguyên (VNĐ)' })
  amount: number;

  /**
   * Web cũ (PayrollTab) gửi kèm trường này. Server bỏ qua và tự đặt ngày báo;
   * khai báo ở đây để forbidNonWhitelisted không chặn request.
   */
  @ApiPropertyOptional({ description: 'Bỏ qua, server tự đặt ngày báo' })
  @IsOptional()
  @IsDateString({}, { message: 'Ngày thanh toán không hợp lệ' })
  paymentDate?: string;
}
