import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class BulkRejectClassTransferRequestsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200, { message: 'Tối đa 200 yêu cầu mỗi lần' })
  @IsMongoId({ each: true, message: 'Yêu cầu không hợp lệ' })
  requestIds: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
