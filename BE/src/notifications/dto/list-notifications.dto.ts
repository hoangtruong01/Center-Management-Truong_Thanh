import { PickType } from '@nestjs/mapped-types';
import { IsMongoId, IsOptional } from 'class-validator';
import { CursorPageDto } from '../../common/pagination/cursor';

export class ListNotificationsDto extends CursorPageDto {
  /** PH xem theo con: thông báo của em này và thông báo không gắn với em nào. */
  @IsOptional()
  @IsMongoId()
  studentId?: string;
}

/** "Đọc tất cả" và "xoá tất cả" trong phạm vi danh sách đang xem. */
export class NotificationScopeDto extends PickType(ListNotificationsDto, [
  'studentId',
] as const) {}
