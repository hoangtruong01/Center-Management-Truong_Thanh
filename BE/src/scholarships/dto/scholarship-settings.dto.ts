import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import { SCHOLARSHIP_MODES, type ScholarshipMode } from '../scholarship-rules';
import type { CapExceedPolicy } from '../schemas/scholarship-settings.schema';

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

export class UpdateScholarshipSettingsDto {
  @IsOptional()
  @IsNumber({}, { message: 'Trần học bổng phải là số từ 0 đến 100' })
  @Min(0, { message: 'Trần học bổng phải là số từ 0 đến 100' })
  @Max(100, { message: 'Trần học bổng phải là số từ 0 đến 100' })
  scholarshipCapPercent?: number;

  @IsOptional()
  @IsIn(['block', 'request_exception'], {
    message: 'Cách xử lý khi vượt trần không hợp lệ',
  })
  capExceedPolicy?: CapExceedPolicy;
}

export class CreateScholarshipTypeDto {
  @Transform(trimmed)
  @IsString({ message: 'Hãy nhập tên loại' })
  @Length(1, 60, { message: 'Tên loại cần từ 1 đến 60 ký tự' })
  name: string;

  @IsIn(SCHOLARSHIP_MODES, { message: 'Hãy chọn phần trăm hoặc số tiền' })
  defaultMode: ScholarshipMode;

  /** Khoảng hợp lệ tuỳ theo defaultMode, kiểm ở service. */
  @IsNumber({}, { message: 'Hãy nhập mức giảm mặc định' })
  defaultValue: number;
}

export class UpdateScholarshipTypeDto {
  @IsOptional()
  @Transform(trimmed)
  @IsString({ message: 'Hãy nhập tên loại' })
  @Length(1, 60, { message: 'Tên loại cần từ 1 đến 60 ký tự' })
  name?: string;

  @IsOptional()
  @IsIn(SCHOLARSHIP_MODES, { message: 'Hãy chọn phần trăm hoặc số tiền' })
  defaultMode?: ScholarshipMode;

  @IsOptional()
  @IsNumber({}, { message: 'Hãy nhập mức giảm mặc định' })
  defaultValue?: number;

  @IsOptional()
  @IsBoolean({ message: 'Trạng thái loại học bổng không hợp lệ' })
  active?: boolean;
}
