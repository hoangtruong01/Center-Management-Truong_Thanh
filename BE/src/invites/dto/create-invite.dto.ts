import { IsDateString, IsIn, IsOptional, IsString } from 'class-validator';
import { UserRole } from '../../common/enums/role.enum';

/** DAT-01: không mời được vai trò admin. */
export const INVITABLE_ROLES = [
  UserRole.Student,
  UserRole.Parent,
  UserRole.Teacher,
] as const;

export class CreateInviteDto {
  @IsIn(INVITABLE_ROLES, {
    message: 'Vai trò mời chỉ được là học sinh, phụ huynh hoặc giáo viên',
  })
  role: UserRole;

  @IsOptional()
  @IsString()
  classId?: string;

  @IsString()
  branchId: string;

  @IsOptional()
  @IsDateString()
  expiredAt?: string;
}
