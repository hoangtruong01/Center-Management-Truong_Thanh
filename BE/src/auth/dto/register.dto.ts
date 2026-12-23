import {
  IsEmail,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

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

  @IsString()
  @MinLength(6)
  @MaxLength(128)
  password: string;
}
