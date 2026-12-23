import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';

export const PAYOUT_ERROR = {
  INVALID_PAYOUT_INPUT: 'INVALID_PAYOUT_INPUT',
} as const;

/**
 * Lỗi 400 của route báo lương trả { statusCode, code, message } (message là chuỗi,
 * lỗi đầu tiên; đủ danh sách ở details). Lỗi đã có code thì giữ nguyên code.
 * Chỉ gắn vào POST /admin/finance/payroll/payout.
 */
@Catch(BadRequestException)
export class PayoutErrorsFilter implements ExceptionFilter {
  catch(exception: BadRequestException, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const body = exception.getResponse();
    const obj = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    const raw = typeof body === 'string' ? body : obj.message;
    const messages = (Array.isArray(raw) ? raw : [raw]).filter(
      (m): m is string => typeof m === 'string' && m.length > 0,
    );
    const code = typeof obj.code === 'string' ? obj.code : PAYOUT_ERROR.INVALID_PAYOUT_INPUT;

    res.status(400).json({
      statusCode: 400,
      code,
      message: messages[0] ?? 'Dữ liệu báo lương không hợp lệ',
      ...(messages.length > 1 ? { details: messages } : {}),
    });
  }
}
