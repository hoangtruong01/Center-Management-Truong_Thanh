import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches } from 'class-validator';

/** PUT /admin/maintenance và POST /admin/maintenance/start. */
export class MaintenanceContentDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Length(1, 200, { message: 'Lời nhắn từ 1 đến 200 ký tự' })
  message: string;

  /** Có múi giờ ("Z" hoặc "+07:00"), để không hiểu theo múi giờ của máy chủ. */
  @IsOptional()
  @Matches(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/,
    { message: 'Giờ dự kiến không hợp lệ' },
  )
  expectedEndAt?: string | null;
}
