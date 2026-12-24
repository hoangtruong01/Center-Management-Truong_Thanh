import { IsEmail, IsOptional, IsString } from 'class-validator';
import { IsNewPassword } from '../../common/security/password-policy';

export class RegisterByInviteDto {
  @IsString()
  token: string;

  @IsString()
  name: string;

  @IsEmail()
  email: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsNewPassword()
  password: string;
}
