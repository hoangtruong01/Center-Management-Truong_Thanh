import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsMongoId, IsOptional } from 'class-validator';
import {
  DatedPageQueryDto,
  sortKeys,
} from '../../common/pagination/page-query';
import { emptyToUndefined } from '../../common/validation';
import { PaymentStatus } from '../schemas/payment.schema';

/** GET /payments/admin/all theo trang. `from`, `to` tính theo giờ tạo giao dịch. */
export class ListAllPaymentsDto extends DatedPageQueryDto {
  @IsOptional()
  @IsIn(sortKeys('createdAt'))
  sort: string = '-createdAt';

  /** Cơ sở lưu trên giao dịch, thiếu thì cơ sở của học sinh (như báo cáo doanh thu). */
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsMongoId({ message: 'Cơ sở không hợp lệ' })
  branchId?: string;

  /** Một hoặc nhiều trạng thái, cách nhau dấu phẩy: "pending,init". */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value ? value.split(',') : undefined,
  )
  @IsEnum(PaymentStatus, { each: true, message: 'Trạng thái không hợp lệ' })
  status?: PaymentStatus[];
}
