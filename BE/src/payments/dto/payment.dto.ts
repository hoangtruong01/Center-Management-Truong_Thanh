import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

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
}

export class FakeCallbackDto {
  @IsMongoId()
  paymentId: string;

  @IsIn(['SUCCESS', 'CANCELLED'])
  status: 'SUCCESS' | 'CANCELLED';
}
