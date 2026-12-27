import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { PageQueryDto, sortKeys } from '../../common/pagination/page-query';
import { emptyToUndefined } from '../../common/validation';

export class ListSessionsDto extends PageQueryDto {
  @IsOptional()
  @IsIn(sortKeys('startTime'))
  sort: string = 'startTime';

  /** Ngày theo giờ VN, tính theo giờ bắt đầu buổi học. */
  @IsOptional()
  @Transform(emptyToUndefined)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from phải có dạng YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to phải có dạng YYYY-MM-DD' })
  to?: string;

  /** Sai hoặc không được xem thì 404 như khi gọi không có `page`. */
  @IsOptional()
  @IsString()
  classId?: string;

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
