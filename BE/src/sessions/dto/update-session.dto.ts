import { PartialType } from '@nestjs/mapped-types';
import { CreateSessionDto } from './create-session.dto';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { SessionStatus } from './create-session.dto';

export class UpdateSessionDto extends PartialType(CreateSessionDto) {
  @IsOptional()
  @IsEnum(SessionStatus, { message: 'Trạng thái buổi học không hợp lệ' })
  status?: SessionStatus;

  @IsOptional()
  @IsBoolean()
  conflictResolutionRequired?: boolean;

  @IsOptional()
  @IsEnum(['pending', 'resolved'])
  conflictResolutionStatus?: 'pending' | 'resolved';

  /** Lý do huỷ / không duyệt buổi. Chỉ admin, chỉ đi kèm status = "cancelled". */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  cancelReason?: string;
}
