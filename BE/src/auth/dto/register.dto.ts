import {
  IsEmail,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { IsNewPassword } from '../../common/security/password-policy';

export class RegisterDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;

  /** Chi nhánh người đăng ký chọn. Chỉ là đề nghị: admin xem khi duyệt. */
  @IsOptional()
  @IsMongoId()
  branchId?: string;

  @IsNewPassword()
  password: string;
}
