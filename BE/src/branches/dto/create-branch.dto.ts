import { IsString, IsOptional, IsIn, IsBoolean } from 'class-validator';
import { BRANCH_STATUSES, type BranchStatus } from '../schemas/branch.schema';

export class CreateBranchDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  description?: string;

  /** Trường gốc. Gửi kèm thì isActive được tính lại theo status. */
  @IsOptional()
  @IsIn(BRANCH_STATUSES)
  status?: BranchStatus;

  /** Giữ cho app mobile cũ. Chỉ gửi isActive thì status được tính theo nó. */
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
