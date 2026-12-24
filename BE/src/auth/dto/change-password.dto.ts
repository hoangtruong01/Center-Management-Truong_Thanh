import { IsOptional, IsString, MaxLength } from 'class-validator';
import { IsNewPassword } from '../../common/security/password-policy';

export class ChangePasswordDto {
  /** SEC-03 (3.5): 8–128 ký tự, không phổ biến; không giống email/SĐT (kiểm ở service). */
  @IsNewPassword()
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
