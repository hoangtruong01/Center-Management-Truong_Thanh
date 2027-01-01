import { Transform } from 'class-transformer';
import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';
import { emptyToUndefined } from '../../common/validation';

/** Cùng bộ lọc với danh sách khoản thu. Khoản đã huỷ chỉ được tính vào số đã thu. */
export class ClassPaymentSummaryDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsMongoId({ message: 'Lớp không hợp lệ' })
  classId?: string;

  /** Cơ sở hiện tại của lớp. Lớp chưa gán cơ sở hoặc không còn tồn tại thì không khớp. */
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsMongoId({ message: 'Cơ sở không hợp lệ' })
  branchId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}
