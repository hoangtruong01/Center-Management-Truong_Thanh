import { BadRequestException } from '@nestjs/common';
import { vnDayRange } from '../utils/vn-time';

/** Khoảng ngày theo giờ VN (YYYY-MM-DD), tính trọn cả ngày đầu và ngày cuối. */
export interface VnDateRange {
  from?: string;
  to?: string;
}

/** Ngày không có thật (VD 2026-02-30) → 400, không để tràn sang ngày khác hay lỗi 500. */
function dayOf(value: string) {
  let range: ReturnType<typeof vnDayRange> | null = null;
  try {
    range = vnDayRange(`${value}T12:00:00+07:00`);
  } catch {
    range = null;
  }
  if (!range || range.dateKey !== value) {
    throw new BadRequestException(`Ngày không hợp lệ: ${value}`);
  }
  return range;
}

/** Điều kiện MongoDB cho một trường thời gian; `{}` nếu không gửi ngày nào. */
export function vnDateRangeFilter({ from, to }: VnDateRange): {
  $gte?: Date;
  $lte?: Date;
} {
  const range: { $gte?: Date; $lte?: Date } = {};
  if (from) range.$gte = dayOf(from).start;
  if (to) range.$lte = dayOf(to).end;
  if (range.$gte && range.$lte && range.$gte > range.$lte) {
    throw new BadRequestException(
      'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc',
    );
  }
  return range;
}
