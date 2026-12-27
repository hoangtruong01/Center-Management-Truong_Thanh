import { Transform } from 'class-transformer';
import { IsMongoId, IsString, MaxLength, MinLength } from 'class-validator';

export class RejectUserDto {
  @IsMongoId()
  userId: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(5, { message: 'Lý do từ chối cần ít nhất 5 ký tự' })
  @MaxLength(500, { message: 'Lý do từ chối tối đa 500 ký tự' })
  reason: string;
}
