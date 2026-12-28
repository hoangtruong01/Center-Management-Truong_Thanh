import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
} from 'class-validator';
import { PageQueryDto, sortKeys } from '../../common/pagination/page-query';
import { emptyToUndefined } from '../../common/validation';
import {
  PERIOD_PATTERN,
  SCHOLARSHIP_MODES,
  type ScholarshipMode,
} from '../scholarship-rules';

const emptyToNull = ({ value }: { value: unknown }) =>
  value === '' ? null : value;

/** Lý do được giữ xuống dòng, chỉ bỏ khoảng trắng hai đầu. */
const trimEnds = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const REASON = { message: 'Hãy ghi lý do, từ 5 đến 500 ký tự' };

class ApplyToUnpaidDto {
  /** true: tính lại cả khoản chưa đóng trong thời hạn. Khoản đã đóng không bao giờ đổi. */
  @IsOptional()
  @IsBoolean({ message: 'Lựa chọn tính lại khoản chưa đóng không hợp lệ' })
  applyToUnpaid?: boolean;
}

export class GrantScholarshipDto extends ApplyToUnpaidDto {
  @IsMongoId({ message: 'Hãy chọn học sinh' })
  studentId: string;

  @IsMongoId({ message: 'Hãy chọn loại học bổng' })
  typeId: string;

  @IsIn(SCHOLARSHIP_MODES, { message: 'Hãy chọn phần trăm hoặc số tiền' })
  mode: ScholarshipMode;

  /** Khoảng hợp lệ tuỳ theo mode, kiểm ở service. */
  @IsNumber({}, { message: 'Hãy nhập mức giảm' })
  value: number;

  @Matches(PERIOD_PATTERN, { message: 'Kỳ bắt đầu phải có dạng YYYY-MM' })
  fromPeriod: string;

  /** Bỏ trống: không thời hạn. */
  @Transform(emptyToNull)
  @IsOptional()
  @Matches(PERIOD_PATTERN, { message: 'Kỳ kết thúc phải có dạng YYYY-MM' })
  toPeriod?: string | null;

  @Transform(trimEnds)
  @IsString(REASON)
  @Length(5, 500, REASON)
  reason: string;

  /** Học bổng hiện tại mà admin đã xem và đồng ý thay. */
  @IsOptional()
  @IsMongoId({ message: 'Học bổng cần thay không hợp lệ' })
  replaceId?: string;
}

export class UpdateScholarshipDto extends ApplyToUnpaidDto {
  @IsOptional()
  @IsMongoId({ message: 'Hãy chọn loại học bổng' })
  typeId?: string;

  @IsOptional()
  @IsIn(SCHOLARSHIP_MODES, { message: 'Hãy chọn phần trăm hoặc số tiền' })
  mode?: ScholarshipMode;

  @IsOptional()
  @IsNumber({}, { message: 'Hãy nhập mức giảm' })
  value?: number;

  @IsOptional()
  @Matches(PERIOD_PATTERN, { message: 'Kỳ bắt đầu phải có dạng YYYY-MM' })
  fromPeriod?: string;

  /** null: không thời hạn. Không gửi: giữ nguyên. */
  @Transform(emptyToNull)
  @IsOptional()
  @Matches(PERIOD_PATTERN, { message: 'Kỳ kết thúc phải có dạng YYYY-MM' })
  toPeriod?: string | null;

  @Transform(trimEnds)
  @IsString(REASON)
  @Length(5, 500, REASON)
  reason: string;
}

export class StopScholarshipDto extends ApplyToUnpaidDto {
  @Transform(trimEnds)
  @IsString(REASON)
  @Length(5, 500, REASON)
  reason: string;
}

export class ListScholarshipsDto extends PageQueryDto {
  @IsOptional()
  @IsIn(sortKeys('createdAt', 'studentName', 'lastPeriod'))
  sort: string = '-createdAt';

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsMongoId({ message: 'Loại học bổng không hợp lệ' })
  typeId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(['active', 'upcoming', 'expiring', 'ended'], {
    message: 'Trạng thái học bổng không hợp lệ',
  })
  status?: 'active' | 'upcoming' | 'expiring' | 'ended';
}
