import { Transform } from 'class-transformer';
import { IsIn, IsMongoId, IsOptional, IsString } from 'class-validator';
import { PageQueryDto, sortKeys } from '../../common/pagination/page-query';
import { emptyToUndefined } from '../../common/validation';

export class ListClassPaymentRequestsDto extends PageQueryDto {
  @IsOptional()
  @IsIn(sortKeys('createdAt'))
  sort: string = '-createdAt';

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsMongoId({ message: 'Lớp không hợp lệ' })
  classId?: string;

  /** "true" thì lấy cả khoản đã huỷ. */
  @IsOptional()
  @IsString()
  includeCancelled?: string;
}
