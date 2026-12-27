import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { retryOnDuplicateKey } from '../../common/mongo/duplicate-key';
import {
  RefreshSession,
  RefreshSessionDocument,
} from './refresh-session.schema';

/** Gửi lại token cũ trong khoảng này thì nhận đúng token kế tiếp đã cấp. */
export const REFRESH_GRACE_MS = 30_000;

export interface IssuedToken {
  jti: string;
  issuedAt: Date;
  expiresAt: Date;
}

/**
 * DAT-08: mỗi phiên chỉ có một refresh token còn hiệu lực. Mọi thay đổi là cập nhật có điều kiện
 * trên đúng token đang thấy, nên hai yêu cầu cùng lúc không tạo ra hai token.
 */
@Injectable()
export class RefreshSessionsService {
  private readonly logger = new Logger(RefreshSessionsService.name);

  constructor(
    @InjectModel(RefreshSession.name)
    private readonly model: Model<RefreshSessionDocument>,
  ) {}

  async start(sid: string, userId: string, token: IssuedToken): Promise<void> {
    await this.model.create({
      _id: sid,
      userId: new Types.ObjectId(userId),
      current: token.jti,
      expiresAt: token.expiresAt,
    });
  }

  /**
   * Đổi token `jti` lấy `next`. Trả token phải gửi cho client, hoặc null khi phiên đã bị thu hồi.
   * - Token đang hiệu lực: đổi sang `next`.
   * - Token liền trước, trong 30 giây: trả token kế tiếp đã cấp, không cấp thêm.
   * - Token liền trước, quá 30 giây, token kế tiếp chưa dùng (client không nhận được phản hồi):
   *   cấp `next`, bỏ token kế tiếp cũ.
   * - Token khác (đã qua hơn một lần đổi, hoặc đã bị bỏ): có người dùng lại, thu hồi cả phiên.
   */
  async rotate(
    sid: string,
    jti: string | undefined,
    next: IssuedToken,
  ): Promise<Pick<IssuedToken, 'jti' | 'issuedAt'> | null> {
    if (!jti) return null;
    const live = { _id: sid, revokedAt: null };
    const issue = {
      current: next.jti,
      rotatedAt: next.issuedAt,
      expiresAt: next.expiresAt,
    };
    const used = await this.model.updateOne(
      { ...live, current: jti },
      { $set: { ...issue, previous: jti } },
    );
    if (used.modifiedCount === 1) return next;

    const session = await this.model.findOne(live).lean().exec();
    if (!session) return null;
    const { current, previous, rotatedAt } = session;
    if (previous === jti && current && rotatedAt) {
      if (next.issuedAt.getTime() - rotatedAt.getTime() <= REFRESH_GRACE_MS) {
        return { jti: current, issuedAt: rotatedAt };
      }
      const replaced = await this.model.updateOne(
        { ...live, previous, current },
        { $set: issue },
      );
      // Không đổi được: yêu cầu khác vừa đổi trước, đọc lại rồi quyết định.
      return replaced.modifiedCount === 1 ? next : this.rotate(sid, jti, next);
    }

    await this.model.updateOne(live, { $set: { revokedAt: new Date() } });
    this.logger.warn(
      `Thu hồi phiên ${sid} của ${session.userId.toString()}: refresh token cũ bị dùng lại`,
    );
    return null;
  }

  /** Gọi lại nhiều lần không sao. Chưa có bản ghi (token kiểu cũ) thì tạo để nhớ đã thu hồi. */
  async revoke(sid: string, userId: string, expiresAt: Date): Promise<void> {
    await retryOnDuplicateKey(() =>
      this.model
        .updateOne(
          { _id: sid },
          {
            $set: { revokedAt: new Date() },
            $setOnInsert: { userId: new Types.ObjectId(userId), expiresAt },
          },
          { upsert: true },
        )
        .exec(),
    );
  }

  async isRevoked(sid: string): Promise<boolean> {
    return !!(await this.model.exists({ _id: sid, revokedAt: { $ne: null } }));
  }
}
