import { IsMongoId, IsOptional, IsString } from 'class-validator';

export class CreateNotificationDto {
  @IsString()
  title: string;

  @IsString()
  body: string;

  @IsOptional()
  @IsString()
  type?: string;

  /** Người nhận. Bỏ trống = thông báo chung (chỉ admin; học sinh/phụ huynh bị gán = chính họ). */
  @IsOptional()
  @IsMongoId()
  userId?: string;

  /** Học sinh mà thông báo nói tới, để app phụ huynh lọc theo con. */
  @IsOptional()
  @IsMongoId()
  studentId?: string;
}
