import { ArrayMaxSize, ArrayMinSize, IsArray, IsMongoId } from 'class-validator';

export class BulkApproveClassTransferRequestsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200, { message: 'Tối đa 200 yêu cầu mỗi lần' })
  @IsMongoId({ each: true, message: 'Yêu cầu không hợp lệ' })
  requestIds: string[];
}
