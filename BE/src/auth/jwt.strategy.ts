import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { UsersService } from '../users/users.service';
import { RequestWithUser } from '../common/interfaces/request-with-user';
import { UserDocument } from '../users/schemas/user.schema';
import { UserStatus } from '../common/enums/user-status.enum';
import { checkJwtSecrets } from '../common/security/jwt-secrets';

/** Pending/Locked bị chặn. Bản ghi cũ không có status vẫn qua (mặc định schema là active). */
export function isBlockedStatus(status: unknown): boolean {
  return status === UserStatus.Locked || status === UserStatus.Pending;
}

/** SEC-03 (3.2): token thuộc phiên đã bị thu hồi (đổi mật khẩu, reset, khoá, đăng xuất mọi nơi). */
export const AUTH_SESSION_REVOKED = 'AUTH_SESSION_REVOKED';

export function sessionRevokedError() {
  return new UnauthorizedException({
    statusCode: 401,
    code: AUTH_SESSION_REVOKED,
    message: 'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại',
  });
}

/** Token cũ (không có tv) và user cũ (không có tokenVersion) đều tính là 0. */
export function isTokenRevoked(
  payload: { tv?: unknown },
  user: { tokenVersion?: unknown },
): boolean {
  const tv = typeof payload.tv === 'number' ? payload.tv : 0;
  const current = typeof user.tokenVersion === 'number' ? user.tokenVersion : 0;
  return tv !== current;
}

interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  branchId?: string;
  tv?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly usersService: UsersService) {
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error('Missing required env JWT_SECRET');
    }
    // Production: dừng nếu khoá là giá trị mẫu / access trùng refresh; khoá ngắn chỉ cảnh báo.
    checkJwtSecrets(
      {
        NODE_ENV: process.env.NODE_ENV,
        JWT_SECRET: jwtSecret,
        REFRESH_JWT_SECRET: process.env.REFRESH_JWT_SECRET,
      },
      (m) => new Logger('JwtSecrets').warn(m),
    );

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: jwtSecret,
      passReqToCallback: true,
    });
  }

  async validate(req: RequestWithUser, payload: JwtPayload) {
    const user = await this.usersService
      .findById(payload.sub)
      .catch(() => null);
    if (!user) throw new UnauthorizedException('User not found');
    // Token cũ của tài khoản đã bị khoá hoặc chưa được duyệt không còn dùng được.
    if (isBlockedStatus(user.status)) {
      throw new UnauthorizedException('User is not active');
    }
    if (isTokenRevoked(payload, user)) throw sessionRevokedError();
    // attach for downstream guards
    req.user = user as UserDocument;
    return user;
  }
}
