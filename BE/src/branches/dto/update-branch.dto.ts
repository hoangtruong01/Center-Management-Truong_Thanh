import { PartialType } from '@nestjs/mapped-types';
import { CreateBranchDto } from './create-branch.dto';

/** status / isActive kế thừa từ CreateBranchDto (status: IsIn, isActive: IsBoolean). */
export class UpdateBranchDto extends PartialType(CreateBranchDto) {}
