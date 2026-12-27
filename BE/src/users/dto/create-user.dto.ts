import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsArray,
  IsBoolean,
  IsNumber,
  Min,
  Max,
} from 'class-validator';
import { IsNewPassword } from '../../common/security/password-policy';
import { Transform } from 'class-transformer';
import { UserRole } from '../../common/enums/role.enum';
import { IsAllowedAvatarUrl } from '../../common/security/avatar-url';
import { normalizeEmail } from '../../common/email-match';
import { toSubjectName } from '../../common/subject-codes';
import { UserStatus } from '../../common/enums/user-status.enum';
import { Gender, ScholarshipType } from '../schemas/user.schema';

export class CreateUserDto {
  @IsString()
  name: string;

  @IsEmail()
  email: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  /**
   * Không gửi: admin tạo tài khoản thì BE sinh mật khẩu tạm ngẫu nhiên và trả về
   * 1 lần (tempPassword). Các luồng tự đăng ký luôn gửi mật khẩu.
   * Chuỗi rỗng "" (form để trống) được coi như không gửi.
   */
  @Transform(({ value }) => (value === '' ? undefined : value))
  @IsOptional()
  @IsNewPassword()
  password?: string;

  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  // Chỉ ảnh trên Cloudinary của trung tâm (kiểm khi ghi; xem common/security/avatar-url.ts).
  @IsOptional()
  @IsString()
  @IsAllowedAvatarUrl()
  avatarUrl?: string;

  @IsOptional()
  dateOfBirth?: Date;

  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @IsOptional()
  mustChangePassword?: boolean;

  // Email con (dành cho phụ huynh). Lưu dạng chuẩn: bỏ khoảng trắng, chữ thường.
  @Transform(({ value }) => normalizeEmail(value))
  @IsOptional()
  @IsString()
  childEmail?: string;

  // Thông tin phụ huynh (của học sinh)
  @IsOptional()
  @IsString()
  parentName?: string;

  @IsOptional()
  @IsString()
  parentPhone?: string;

  // ===== Thông tin dành cho Giáo viên =====
  // Danh sách môn học giáo viên có thể dạy
  @IsOptional()
  @Transform(toSubjectName)
  @IsArray()
  @IsString({ each: true })
  subjects?: string[];

  // Mô tả/ghi chú về giáo viên
  @IsOptional()
  @IsString()
  teacherNote?: string;

  // Trình độ học vấn
  @IsOptional()
  @IsString()
  qualification?: string;

  // ===== Thông tin học bổng (dành cho học sinh) =====
  @IsOptional()
  @IsBoolean()
  hasScholarship?: boolean;

  @IsOptional()
  @IsEnum(ScholarshipType)
  scholarshipType?: ScholarshipType;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  scholarshipPercent?: number;
}
