import { SetMetadata } from '@nestjs/common';

export const ALLOW_MUST_CHANGE_PASSWORD_KEY = 'allowMustChangePassword';

/**
 * Đánh dấu route vẫn dùng được khi tài khoản còn cờ mustChangePassword
 * (đăng nhập bằng mật khẩu mặc định). Mọi route khác sau JwtAuthGuard trả 403
 * với code MUST_CHANGE_PASSWORD cho tới khi người dùng đổi mật khẩu.
 */
export const AllowWhenMustChangePassword = () =>
  SetMetadata(ALLOW_MUST_CHANGE_PASSWORD_KEY, true);
