import { IsIn, IsOptional } from 'class-validator';
import { PageQueryDto, sortKeys } from '../../common/pagination/page-query';

export class ListBranchesDto extends PageQueryDto {
  @IsOptional()
  @IsIn(sortKeys('name', 'createdAt'))
  sort: string = 'name';
}
