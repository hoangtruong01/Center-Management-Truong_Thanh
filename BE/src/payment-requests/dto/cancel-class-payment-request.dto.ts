import { IsOptional, IsString, Length } from 'class-validator';
import { Transform } from 'class-transformer';

/** Lý do mặc định khi client cũ gọi DELETE không có body (giữ 1 đợt, xem FIN-01). */
export const DEFAULT_CANCEL_REASON = 'Không ghi lý do';

/** DELETE /payment-requests/class/:id */
export class CancelClassPaymentRequestDto {
  // TODO(FIN-01): bắt buộc `reason` khi web đã gửi lý do (sau 1 đợt deploy).
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(5, 500, { message: 'Lý do huỷ cần từ 5 đến 500 ký tự' })
  reason?: string;
}
