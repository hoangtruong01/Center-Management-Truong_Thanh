import { IsBoolean, IsOptional } from 'class-validator';

export class ResetPasswordDto {
  /** Vẫn cấp lại dù admin khác vừa cấp mật khẩu tạm cho tài khoản này. */
  @IsOptional()
  @IsBoolean()
  force?: boolean;
}
