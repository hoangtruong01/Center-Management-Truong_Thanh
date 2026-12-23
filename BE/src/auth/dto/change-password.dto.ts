import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @IsString()
  @MinLength(6, { message: 'Mật khẩu mới phải có ít nhất 6 ký tự' })
  @MaxLength(128)
  newPassword: string;

  /**
   * Bắt buộc, trừ khi tài khoản đang ở trạng thái phải đổi mật khẩu
   * (đăng nhập lần đầu bằng mật khẩu mặc định).
   */
  @IsOptional()
  @IsString()
  @MaxLength(128)
  currentPassword?: string;
}
