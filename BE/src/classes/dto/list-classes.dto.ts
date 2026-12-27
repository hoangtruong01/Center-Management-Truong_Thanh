import { Transform } from 'class-transformer';
import { IsIn, IsMongoId, IsOptional, IsString } from 'class-validator';
import { PageQueryDto, sortKeys } from '../../common/pagination/page-query';
import { emptyToUndefined } from '../../common/validation';

export class ListClassesDto extends PageQueryDto {
  @IsOptional()
  @IsIn(sortKeys('createdAt', 'name'))
  sort: string = '-createdAt';

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsMongoId({ message: 'Cơ sở không hợp lệ' })
  branchId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsMongoId({ message: 'Giáo viên không hợp lệ' })
  teacherId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(['active', 'inactive', 'completed'])
  status?: 'active' | 'inactive' | 'completed';

  /** Lớp của một học sinh. Sai hoặc không được xem thì 404 như khi gọi không có `page`. */
  @IsOptional()
  @IsString()
  studentId?: string;

  /** Chỉ có tác dụng với admin. */
  @IsOptional()
  @IsString()
  includeArchived?: string;

  @IsOptional()
  @IsString()
  archivedOnly?: string;
}
