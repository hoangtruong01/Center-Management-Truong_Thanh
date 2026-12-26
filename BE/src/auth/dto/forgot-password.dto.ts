import { IsEmail, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

/** Giới hạn độ dài form liên hệ admin (route công khai, lưu thẳng vào approvals). */
export const CONTACT_NAME_MAX = 100;
export const CONTACT_PHONE_MAX = 20;
export const CONTACT_MESSAGE_MAX = 1000;
export const CONTACT_TYPES = ['register', 'support', 'other'] as const;
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';

/** Ô để trống trên form gửi lên chuỗi rỗng: coi như không nhập. */
const BlankToUndefined = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && !value.trim() ? undefined : value,
  );

export class ForgotPasswordDto {
  @ApiProperty({
    description: 'Email của người dùng',
    example: 'user@example.com',
  })
  @IsEmail()
  email: string;
}

export class ContactAdminDto {
  @ApiProperty({ description: 'Tên người liên hệ', example: 'Nguyễn Văn A' })
  @IsString()
  @MaxLength(CONTACT_NAME_MAX)
  name: string;

  @ApiProperty({
    description: 'Email liên hệ. Cần ít nhất email hoặc số điện thoại',
    example: 'user@example.com',
    required: false,
  })
  @BlankToUndefined()
  @IsOptional()
  @IsEmail({}, { message: 'Email không hợp lệ' })
  email?: string;

  @ApiProperty({
    description: 'Số điện thoại. Cần ít nhất email hoặc số điện thoại',
    example: '0901234567',
    required: false,
  })
  @BlankToUndefined()
  @IsOptional()
  @IsString()
  @MaxLength(CONTACT_PHONE_MAX)
  phone?: string;

  @ApiProperty({
    description: 'Nội dung tin nhắn',
    example: 'Tôi muốn đăng ký tài khoản...',
  })
  @IsString()
  @MaxLength(CONTACT_MESSAGE_MAX)
  message: string;

  @ApiProperty({
    description: 'Loại yêu cầu',
    example: 'register',
    enum: ['register', 'support', 'other'],
  })
  @IsString()
  @IsIn(CONTACT_TYPES)
  type: 'register' | 'support' | 'other';
}

export class ValidateLoginDto {
  @ApiProperty({
    description: 'Email của người dùng',
    example: 'user@example.com',
  })
  @IsEmail()
  email: string;

  @ApiProperty({ description: 'Vai trò được chọn', example: 'student' })
  @IsString()
  role: string;

  @ApiProperty({
    description: 'ID chi nhánh được chọn',
    example: '507f1f77bcf86cd799439011',
  })
  @IsString()
  branchId: string;
}
