import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { normalizeEmail } from '../../common/email-match';
import { LoginAttempt, LoginAttemptDocument } from './login-attempt.schema';

/** SEC-03 (3.3): 5 lần sai trong 15 phút → khoá 15 phút. */
export const MAX_LOGIN_FAILURES = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_LOCK_MS = 15 * 60 * 1000;
/** Bản ghi giữ thêm 1 ngày sau lần ghi cuối rồi TTL tự xoá. */
const RECORD_TTL_MS = 24 * 60 * 60 * 1000;

export const AUTH_TOO_MANY_ATTEMPTS = 'AUTH_TOO_MANY_ATTEMPTS';

export class TooManyLoginAttemptsException extends HttpException {
  constructor(readonly retryAfter: number) {
    const minutes = Math.max(1, Math.ceil(retryAfter / 60));
    super(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: AUTH_TOO_MANY_ATTEMPTS,
        message: `Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ${minutes} phút`,
        retryAfter,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

/** a***@gmail.com: chỉ để ghi log, không lộ đủ địa chỉ. */
export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at <= 0) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

const keyOf = (email: string) => String(normalizeEmail(email));

@Injectable()
export class LoginAttemptsService {
  private readonly logger = new Logger(LoginAttemptsService.name);

  constructor(
    @InjectModel(LoginAttempt.name)
    private readonly model: Model<LoginAttemptDocument>,
  ) {}

  /** Đang bị khoá → 429 (gọi TRƯỚC khi so mật khẩu). */
  async assertNotLocked(email: string, now = new Date()): Promise<void> {
    const doc = await this.model
      .findOne({ key: keyOf(email) })
      .select('lockedUntil')
      .lean()
      .exec();
    const until = doc?.lockedUntil ? new Date(doc.lockedUntil).getTime() : 0;
    if (until > now.getTime()) {
      throw new TooManyLoginAttemptsException(
        Math.ceil((until - now.getTime()) / 1000),
      );
    }
  }

  /**
   * Ghi 1 lần sai (nguyên tử, an toàn khi nhiều instance). Lần sai đầu đã quá
   * 15 phút thì đếm lại từ 1. Đủ ngưỡng → khoá và ném 429.
   */
  async recordFailure(email: string, now = new Date()): Promise<void> {
    const key = keyOf(email);
    const windowFloor = new Date(now.getTime() - LOGIN_WINDOW_MS);
    const freshWindow = {
      $or: [
        { $eq: [{ $ifNull: ['$windowStart', null] }, null] },
        { $lte: ['$windowStart', windowFloor] },
      ],
    };
    const doc = await this.model
      .findOneAndUpdate(
        { key },
        [
          {
            $set: {
              key,
              failures: {
                $cond: [
                  freshWindow,
                  1,
                  { $add: [{ $ifNull: ['$failures', 0] }, 1] },
                ],
              },
              windowStart: { $cond: [freshWindow, now, '$windowStart'] },
              expiresAt: new Date(now.getTime() + RECORD_TTL_MS),
            },
          },
          {
            $set: {
              lockedUntil: {
                $cond: [
                  { $gte: ['$failures', MAX_LOGIN_FAILURES] },
                  new Date(now.getTime() + LOGIN_LOCK_MS),
                  '$$REMOVE',
                ],
              },
            },
          },
        ],
        { upsert: true, new: true },
      )
      .lean()
      .exec();

    if (doc && doc.failures >= MAX_LOGIN_FAILURES) {
      this.logger.warn(
        `Tạm khoá đăng nhập ${maskEmail(key)} sau ${doc.failures} lần sai`,
      );
      throw new TooManyLoginAttemptsException(Math.ceil(LOGIN_LOCK_MS / 1000));
    }
  }

  /** Đăng nhập đúng / admin reset mật khẩu / admin mở khoá: xoá bộ đếm. */
  async clear(email: string | null | undefined): Promise<void> {
    if (!email) return;
    await this.model.deleteOne({ key: keyOf(email) }).exec();
  }
}
