import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { UsersService } from '../users/users.service';
import { RequestWithUser } from '../common/interfaces/request-with-user';
import { UserDocument } from '../users/schemas/user.schema';
import { UserStatus } from '../common/enums/user-status.enum';

/** Pending/Locked bị chặn. Bản ghi cũ không có status vẫn qua (mặc định schema là active). */
export function isBlockedStatus(status: unknown): boolean {
  return status === UserStatus.Locked || status === UserStatus.Pending;
}

interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  branchId?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly usersService: UsersService) {
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error('Missing required env JWT_SECRET');
    }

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
    // attach for downstream guards
    req.user = user as UserDocument;
    return user;
  }
}
