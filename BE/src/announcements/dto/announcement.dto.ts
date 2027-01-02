import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInstance,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Cursor, PAGE_SIZE_MAX } from '../../common/pagination/cursor';
import { emptyToUndefined } from '../../common/validation';
import {
  ANNOUNCEMENT_ROLES,
  ANNOUNCEMENT_SCOPES,
  type AnnouncementRole,
  type AnnouncementScope,
} from '../schemas/announcement.schema';

const tidyText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : value;

/** Gửi cho ai. `branchId`, `classId` chỉ có nghĩa với phạm vi tương ứng. */
class AnnouncementTargetDto {
  @IsArray()
  @ArrayNotEmpty({ message: 'Chọn ít nhất một nhóm người nhận' })
  @ArrayUnique()
  @IsIn(ANNOUNCEMENT_ROLES, { each: true })
  roles: AnnouncementRole[];

  @IsIn(ANNOUNCEMENT_SCOPES)
  scope: AnnouncementScope;

  @Transform(emptyToUndefined)
  @ValidateIf((dto: AnnouncementTargetDto) => dto.scope === 'branch')
  @IsMongoId({ message: 'Chọn cơ sở nhận thông báo' })
  branchId?: string;

  @Transform(emptyToUndefined)
  @ValidateIf((dto: AnnouncementTargetDto) => dto.scope === 'class')
  @IsMongoId({ message: 'Chọn lớp nhận thông báo' })
  classId?: string;
}

export class AnnouncementAudienceDto extends AnnouncementTargetDto {
  /** Trên URL là chuỗi cách nhau bằng dấu phẩy. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((role) => role.trim())
          .filter(Boolean)
      : value,
  )
  declare roles: AnnouncementRole[];
}

export class CreateAnnouncementDto extends AnnouncementTargetDto {
  /** Máy khách tạo một lần cho mỗi thông báo và giữ nguyên khi gửi lại. */
  @IsUUID()
  requestId: string;

  @Transform(tidyText)
  @IsString()
  @Length(1, 100, { message: 'Tiêu đề từ 1 đến 100 ký tự' })
  title: string;

  @Transform(tidyText)
  @IsString()
  @Length(1, 1000, { message: 'Nội dung từ 1 đến 1000 ký tự' })
  body: string;
}

export class ListAnnouncementsDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  /** `nextCursor` của trang trước. */
  @IsOptional()
  @Transform(({ value }) => (value === '' ? undefined : Cursor.parse(value)))
  @IsInstance(Cursor, { message: 'cursor không hợp lệ' })
  cursor?: Cursor;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PAGE_SIZE_MAX)
  limit: number = 20;
}
