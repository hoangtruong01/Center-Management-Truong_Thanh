import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import { CreateUserDto } from './create-user.dto';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsArray,
  IsNumber,
  Min,
  Max,
} from 'class-validator';
import { UserRole } from '../../common/enums/role.enum';
import { IsAllowedAvatarUrl } from '../../common/security/avatar-url';
import { normalizeEmail } from '../../common/email-match';
import { toSubjectName } from '../../common/subject-codes';
import { UserStatus } from '../../common/enums/user-status.enum';
import { Gender, ScholarshipType } from '../schemas/user.schema';

export class UpdateUserDto extends PartialType(CreateUserDto) {
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsBoolean()
  mustChangePassword?: boolean;

  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  // Chỉ ảnh trên Cloudinary của trung tâm (kiểm khi ghi; xem common/security/avatar-url.ts).
  @IsOptional()
  @IsString()
  @IsAllowedAvatarUrl()
  avatarUrl?: string;

  // Thông tin phụ huynh của học sinh
  @IsOptional()
  @IsString()
  parentName?: string;

  @IsOptional()
  @IsString()
  parentPhone?: string;

  // Email con (dành cho phụ huynh). Lưu dạng chuẩn: bỏ khoảng trắng, chữ thường.
  @Transform(({ value }) => normalizeEmail(value))
  @IsOptional()
  @IsString()
  childEmail?: string;

  // ===== Thông tin dành cho Giáo viên =====
  @IsOptional()
  @Transform(toSubjectName)
  @IsArray()
  @IsString({ each: true })
  subjects?: string[];

  @IsOptional()
  @IsString()
  teacherNote?: string;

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
