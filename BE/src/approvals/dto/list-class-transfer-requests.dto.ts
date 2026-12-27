import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { emptyToUndefined } from '../../common/validation';
import { ApprovalStatus } from '../schemas/approval-request.schema';

export class ListClassTransferRequestsDto {
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsEnum(ApprovalStatus, { message: 'Trạng thái yêu cầu không hợp lệ' })
  status?: ApprovalStatus;

  /** Tìm theo tên học sinh, tên lớp cũ, tên lớp mới. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}
