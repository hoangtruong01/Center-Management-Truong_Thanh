import { IsIn, IsOptional, IsString } from 'class-validator';
import {
  DatedPageQueryDto,
  sortKeys,
} from '../../common/pagination/page-query';

/** `from`, `to` tính theo giờ bắt đầu buổi học. */
export class ListSessionsDto extends DatedPageQueryDto {
  @IsOptional()
  @IsIn(sortKeys('startTime'))
  sort: string = 'startTime';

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
