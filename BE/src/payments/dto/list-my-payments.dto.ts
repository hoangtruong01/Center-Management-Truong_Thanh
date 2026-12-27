import { IsIn, IsOptional } from 'class-validator';
import { PageQueryDto, sortKeys } from '../../common/pagination/page-query';

export class ListMyPaymentsDto extends PageQueryDto {
  @IsOptional()
  @IsIn(sortKeys('createdAt'))
  sort: string = '-createdAt';
}
