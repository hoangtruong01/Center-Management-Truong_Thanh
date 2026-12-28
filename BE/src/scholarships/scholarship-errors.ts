import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { NOT_FOUND_MESSAGE } from '../common/authz';
import {
  MAX_PAYMENT_AMOUNT,
  MIN_PAYMENT_AMOUNT,
} from '../payment-requests/dto/create-class-payment-request.dto';
import type { ScholarshipMode } from './scholarship-rules';

const CONFLICTS = {
  SCHOLARSHIP_EXISTS:
    'Học sinh đang có học bổng. Xác nhận thay học bổng cũ để tiếp tục.',
  SCHOLARSHIP_CHANGED:
    'Học bổng của học sinh này vừa được thay đổi. Hãy tải lại rồi thử lại.',
  SCHOLARSHIP_STOPPED: 'Học bổng này đã dừng. Hãy cấp học bổng mới.',
  SCHOLARSHIP_PERIOD_OVERLAP:
    'Thời hạn trùng với một học bổng khác của học sinh này.',
  SCHOLARSHIP_TYPE_INACTIVE: 'Loại học bổng này đã ngừng, không cấp mới được.',
  SCHOLARSHIP_TYPE_DUPLICATE: 'Đã có loại học bổng tên này.',
  SCHOLARSHIP_SETTINGS_CHANGED:
    'Cấu hình học bổng vừa được người khác thay đổi. Hãy tải lại rồi thử lại.',
} as const;

export const scholarshipConflict = (
  code: keyof typeof CONFLICTS,
  extra: Record<string, unknown> = {},
) =>
  new ConflictException({
    statusCode: 409,
    code,
    message: CONFLICTS[code],
    ...extra,
  });

export const scholarshipNotFound = () =>
  new NotFoundException({
    statusCode: 404,
    code: 'NOT_FOUND',
    message: NOT_FOUND_MESSAGE,
  });

export const studentNotFound = () =>
  new NotFoundException({
    statusCode: 404,
    code: 'STUDENT_NOT_FOUND',
    message: 'Không tìm thấy học sinh.',
  });

export function assertScholarshipValue(
  mode: ScholarshipMode,
  value: number | undefined,
): void {
  const [min, max, message] =
    mode === 'percent'
      ? [1, 100, 'Phần trăm giảm phải là số nguyên từ 1 đến 100.']
      : [
          MIN_PAYMENT_AMOUNT,
          MAX_PAYMENT_AMOUNT,
          'Số tiền giảm phải là số nguyên từ 1.000đ đến 1.000.000.000đ.',
        ];
  if (
    value === undefined ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new BadRequestException({
      statusCode: 400,
      code: 'SCHOLARSHIP_VALUE_INVALID',
      message,
    });
  }
}

export function assertPeriodOrder(
  fromPeriod: string | null,
  toPeriod: string | null,
): void {
  if (fromPeriod && toPeriod && toPeriod < fromPeriod) {
    throw new BadRequestException({
      statusCode: 400,
      code: 'SCHOLARSHIP_PERIOD_INVALID',
      message: 'Kỳ kết thúc không được trước kỳ bắt đầu.',
    });
  }
}
