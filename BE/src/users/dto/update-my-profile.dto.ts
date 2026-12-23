import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * PATCH /users/me/profile: mọi vai trò tự sửa đúng 3 trường này. Trường khác => 400
 * (forbidNonWhitelisted). Thông tin do trung tâm quản lý (vai trò, chi nhánh, mã, học bổng,
 * qualification, teacherNote...) chỉ admin sửa qua PATCH /users/:id.
 */
export class UpdateMyProfileDto {
  @Transform(trim)
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Họ tên không được để trống' })
  @MaxLength(100, { message: 'Họ tên tối đa 100 ký tự' })
  name?: string;

  /** Chuỗi rỗng "" = xoá số điện thoại. */
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(20, { message: 'Số điện thoại tối đa 20 ký tự' })
  @Matches(/^(\+?\d[\d .-]{5,18})?$/, {
    message:
      'Số điện thoại chỉ gồm chữ số, dấu cách, dấu chấm, gạch ngang, có thể bắt đầu bằng +',
  })
  phone?: string;

  /** URL ảnh (hiện là secure_url của Cloudinary), không nhận data URI/base64. */
  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Đường dẫn ảnh tối đa 500 ký tự' })
  @IsUrl(
    { protocols: ['https'], require_protocol: true },
    { message: 'Ảnh đại diện phải là đường dẫn https' },
  )
  avatarUrl?: string;
}
