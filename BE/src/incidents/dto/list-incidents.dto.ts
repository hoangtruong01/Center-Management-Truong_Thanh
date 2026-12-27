import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsOptional, IsString } from 'class-validator';
import { PageQueryDto, sortKeys } from '../../common/pagination/page-query';
import { emptyToUndefined } from '../../common/validation';
import { IncidentStatus, IncidentType } from '../schemas/incident.schema';

export class ListIncidentsDto extends PageQueryDto {
  @IsOptional()
  @IsIn(sortKeys('createdAt'))
  sort: string = '-createdAt';

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(IncidentStatus)
  status?: IncidentStatus;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(IncidentType)
  type?: IncidentType;

  @IsOptional()
  @IsString()
  reporterId?: string;
}
