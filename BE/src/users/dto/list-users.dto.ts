import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsOptional, IsString } from 'class-validator';
import { UserRole } from '../../common/enums/role.enum';
import { UserStatus } from '../../common/enums/user-status.enum';
import { PageQueryDto, sortKeys } from '../../common/pagination/page-query';
import { emptyToUndefined } from '../../common/validation';
import { ScholarshipType } from '../schemas/user.schema';

export class ListUsersDto extends PageQueryDto {
  @IsOptional()
  @IsIn(sortKeys('createdAt', 'name'))
  sort: string = '-createdAt';

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(UserRole)
  role?: UserRole;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(UserStatus)
  status?: UserStatus;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsString()
  subject?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(['true', 'false'])
  hasScholarship?: 'true' | 'false';

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(ScholarshipType)
  scholarshipType?: ScholarshipType;

  @IsOptional()
  @IsString()
  includeArchived?: string;

  @IsOptional()
  @IsString()
  archivedOnly?: string;
}
