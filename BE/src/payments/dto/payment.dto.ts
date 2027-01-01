import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsInt,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

/** Trần limit của GET /payments/admin/all. */
export const ADMIN_PAYMENTS_MAX_LIMIT = 2000;

export const CREATABLE_PAYMENT_METHODS = ['PAYOS', 'CASH', 'FAKE'] as const;
export type CreatablePaymentMethod = (typeof CREATABLE_PAYMENT_METHODS)[number];

export const PAYMENT_RETURN_PLATFORMS = ['web', 'mobile'] as const;
export type PaymentReturnPlatform = (typeof PAYMENT_RETURN_PLATFORMS)[number];

export class CreatePaymentDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @IsMongoId({ each: true })
  requestIds: string[];

  // FAKE chỉ được chấp nhận khi bật ENABLE_FAKE_PAYMENT ở môi trường dev
  @IsIn(CREATABLE_PAYMENT_METHODS)
  method: CreatablePaymentMethod;

  @IsOptional()
  @IsMongoId()
  studentId?: string; // Phụ huynh truyền studentId của con

  // Nơi nhận kết quả sau khi thanh toán PayOS: web (mặc định) hoặc app mobile
  @IsOptional()
  @IsIn(PAYMENT_RETURN_PLATFORMS)
  platform?: PaymentReturnPlatform;

  // Tổng tiền các khoản đang hiện trên màn. App bản cũ không gửi thì không so.
  @IsOptional()
  @IsInt()
  @Min(0)
  expectedAmount?: number;
}

export class ConfirmCashPaymentDto {
  @IsNotEmpty()
  @IsMongoId()
  paymentId: string;
}

export class CancelCashPaymentDto {
  // Lý do huỷ (vd. "Phụ huynh chuyển sang thanh toán online")
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}

export class ResolveReconciliationDto {
  // Ghi chú cách xử lý (vd. "Đã hoàn 1.500.000đ qua chuyển khoản ngày 23/12")
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note: string;

  @IsIn(['kept', 'refunded'], {
    message: 'Cần chọn kết quả đối soát: đã hoàn tiền hoặc giữ tiền',
  })
  outcome: 'kept' | 'refunded';

  /** Chỉ dùng với outcome = refunded; bỏ trống = hoàn toàn bộ. Trần là số tiền giao dịch. */
  @IsOptional()
  @IsInt({ message: 'Số tiền hoàn phải là số nguyên' })
  @Min(1, { message: 'Số tiền hoàn phải lớn hơn 0' })
  refundedAmount?: number;
}

export class FakeCallbackDto {
  @IsMongoId()
  paymentId: string;

  @IsIn(['SUCCESS', 'CANCELLED'])
  status: 'SUCCESS' | 'CANCELLED';
}

/**
 * GET /payments/admin/all: lọc tuỳ chọn. Không gửi param nào thì trả hết như cũ
 * (app mobile bản cũ không gửi gì). from/to là ngày theo giờ VN (YYYY-MM-DD), tính theo createdAt.
 */
export class AdminPaymentsQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from phải có dạng YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to phải có dạng YYYY-MM-DD' })
  to?: string;

  /** Số giao dịch tối đa, mới nhất trước. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1)
  @Max(ADMIN_PAYMENTS_MAX_LIMIT)
  limit?: number;
}
