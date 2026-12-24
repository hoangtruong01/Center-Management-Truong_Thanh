import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/** PATCH /payment-requests/class/:id/exception/reject */
export class RejectExceptionDto {
  /** Lý do từ chối ngoại lệ. Bỏ khoảng trắng hai đầu; rỗng thì coi như không gửi. */
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
