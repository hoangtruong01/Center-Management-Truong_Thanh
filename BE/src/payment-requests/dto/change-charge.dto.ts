import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsString,
  Length,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  CHARGE_ACTIONS,
  type ChargeAction,
} from '../schemas/student-payment-request.schema';

/** PATCH /payment-requests/student/:id (FIN-04). Số tiền và hạn mới được kiểm trong service để trả mã lỗi riêng. */
export class ChangeChargeDto {
  @IsIn(CHARGE_ACTIONS, { message: 'Thao tác không hợp lệ' })
  action: ChargeAction;

  /** `finalAmount` admin đang thấy. Khác số hiện tại thì trả 409 CHARGE_CHANGED. */
  @IsInt({ message: 'expectedAmount phải là số nguyên' })
  @Min(0)
  expectedAmount: number;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'Vui lòng nhập lý do' })
  @Length(5, 500, { message: 'Lý do cần từ 5 đến 500 ký tự' })
  reason: string;

  /** Chỉ dùng với `adjust`. */
  @ValidateIf((dto: ChangeChargeDto) => dto.action === 'adjust')
  @IsNumber({}, { message: 'Vui lòng nhập số tiền mới' })
  newAmount?: number;

  /** YYYY-MM-DD, chỉ dùng với `extend`. */
  @ValidateIf((dto: ChangeChargeDto) => dto.action === 'extend')
  @IsString({ message: 'Vui lòng chọn hạn nộp mới' })
  newDueDate?: string;
}
