import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsMongoId,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateOrderDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(200, { message: 'Tối đa 200 lớp mỗi lần' })
  @IsMongoId({ each: true, message: 'Lớp không hợp lệ' })
  classIds: string[];

  @IsOptional()
  @IsString()
  note?: string;
}
