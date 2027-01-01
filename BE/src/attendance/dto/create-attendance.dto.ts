import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from 'class-validator';

/** Ô lý do để trống hoặc chỉ có khoảng trắng thì coi như không gửi. */
export const trimmedOrUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

export enum AttendanceStatus {
  Present = 'present',
  Absent = 'absent',
  Late = 'late',
  Excused = 'excused',
}

export class CreateAttendanceDto {
  @IsString()
  sessionId: string;

  @IsString()
  studentId: string;

  @IsEnum(AttendanceStatus)
  status: AttendanceStatus;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;

  /** ATT-02: lý do sửa. Admin đổi trạng thái đã có thì bắt buộc. Chỉ admin xem lại được. */
  @Transform(trimmedOrUndefined)
  @IsOptional()
  @IsString()
  @Length(5, 500, { message: 'Lý do cần từ 5 đến 500 ký tự' })
  reason?: string;
}
