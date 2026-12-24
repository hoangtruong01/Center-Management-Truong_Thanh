import {
  IsEmail,
  IsIn,
  IsMongoId,
  IsOptional,
  MinLength,
} from 'class-validator';
import { UserRole } from '../../common/enums/role.enum';

export class LoginDto {
  @IsEmail()
  email: string;

  @MinLength(6)
  password: string;

  /**
   * SEC-03 (3.4): vai trò người dùng chọn ở màn đăng nhập. Tuỳ chọn: app cũ không gửi.
   * Chỉ kiểm SAU khi mật khẩu đúng; khác vai trò thật => 403 AUTH_ROLE_MISMATCH.
   */
  @IsOptional()
  @IsIn(Object.values(UserRole))
  role?: UserRole;

  /** Cơ sở người dùng chọn. Tuỳ chọn; khác cơ sở của tài khoản => 403 AUTH_BRANCH_MISMATCH. */
  @IsOptional()
  @IsMongoId()
  branchId?: string;
}
