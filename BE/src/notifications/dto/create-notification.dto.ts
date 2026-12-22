import { IsMongoId, IsOptional, IsString } from 'class-validator';

export class CreateNotificationDto {
  @IsString()
  title: string;

  @IsString()
  body: string;

  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsString()
  userId?: string; // if omitted, broadcast

  /** Học sinh mà thông báo nói tới, để app phụ huynh lọc theo con. */
  @IsOptional()
  @IsMongoId()
  studentId?: string;
}
