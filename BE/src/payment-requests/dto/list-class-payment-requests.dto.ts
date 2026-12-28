import { Transform } from 'class-transformer';
import { IsIn, IsMongoId, IsOptional, IsString } from 'class-validator';
import { PageQueryDto, sortKeys } from '../../common/pagination/page-query';
import { emptyToUndefined } from '../../common/validation';
import { ClassPaymentRequestStatus } from '../schemas/class-payment-request.schema';

export class ListClassPaymentRequestsDto extends PageQueryDto {
  @IsOptional()
  @IsIn(sortKeys('createdAt'))
  sort: string = '-createdAt';

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsMongoId({ message: 'Lớp không hợp lệ' })
  classId?: string;

  /** Cơ sở hiện tại của lớp. Lớp chưa gán cơ sở hoặc không còn tồn tại thì không khớp. */
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsMongoId({ message: 'Cơ sở không hợp lệ' })
  branchId?: string;

  /** Chỉ lấy một trạng thái. "cancelled" không cần kèm includeCancelled. */
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(Object.values(ClassPaymentRequestStatus), {
    message: 'Trạng thái không hợp lệ',
  })
  status?: ClassPaymentRequestStatus;

  /** "true" thì lấy cả khoản đã huỷ. */
  @IsOptional()
  @IsString()
  includeCancelled?: string;
}
