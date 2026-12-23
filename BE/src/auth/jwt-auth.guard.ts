import {
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { ALLOW_MUST_CHANGE_PASSWORD_KEY } from '../common/decorators/allow-must-change-password.decorator';

export const MUST_CHANGE_PASSWORD_CODE = 'MUST_CHANGE_PASSWORD';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const ok = (await super.canActivate(context)) as boolean;
    if (!ok || context.getType() !== 'http') return ok;

    const req = context
      .switchToHttp()
      .getRequest<{ user?: { mustChangePassword?: boolean } }>();
    if (!req.user?.mustChangePassword) return true;

    const allowed = this.reflector.getAllAndOverride<boolean>(
      ALLOW_MUST_CHANGE_PASSWORD_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (allowed) return true;

    // Tài khoản đang dùng mật khẩu mặc định: chỉ được đổi mật khẩu.
    throw new ForbiddenException({
      statusCode: 403,
      code: MUST_CHANGE_PASSWORD_CODE,
      message: 'Bạn cần đổi mật khẩu trước khi tiếp tục sử dụng.',
    });
  }
}
