import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '../enums/role.enum';
import { sameId, toIdString } from '../authz/id.util';

export const SKIP_BRANCH_CHECK_KEY = 'skipBranchCheck';

/** Chi nhánh đã kiểm, guard gắn lên request cho service dùng. */
export const AUTHZ_BRANCH_KEY = 'authzBranchId';

type BranchRequest = {
  user?: { role?: string; branchId?: unknown };
  params?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
  [AUTHZ_BRANCH_KEY]?: string;
};

/**
 * Kiểm `branchId` trong params/query/body so với chi nhánh của người gọi.
 * - Admin: qua tất cả.
 * - Người khác: phải có chi nhánh; mọi branchId gửi lên phải là chuỗi và trùng chi nhánh của mình
 *   (mảng `?branchId=a&branchId=b` và 'ALL' đều bị chặn).
 *
 * KHÔNG gắn global: phải đứng SAU JwtAuthGuard (cần req.user), và chỉ nhìn key `branchId`.
 * Quyền theo classId/studentId/:id do AccessPolicyService kiểm trong service.
 * Service nên lấy chi nhánh qua `AccessPolicyService.effectiveBranchId`, không đọc thẳng query.
 */
@Injectable()
export class BranchAccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const skip = this.reflector.getAllAndOverride<boolean>(
      SKIP_BRANCH_CHECK_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (skip) return true;

    const req = context.switchToHttp().getRequest<BranchRequest>();
    if (!req.user) throw new UnauthorizedException();
    if (req.user.role === UserRole.Admin) return true;

    const own = toIdString(req.user.branchId);
    if (!own) throw new ForbiddenException('Tài khoản chưa gắn chi nhánh');

    for (const value of [
      req.params?.branchId,
      req.query?.branchId,
      req.body?.branchId,
    ]) {
      if (value === undefined || value === null || value === '') continue;
      if (typeof value !== 'string' || !sameId(value, own)) {
        throw new ForbiddenException(
          'Bạn không có quyền truy cập dữ liệu của chi nhánh khác',
        );
      }
    }
    // Không gán lại req.query: ở Express 5 (Nest 11) req.query là getter.
    req[AUTHZ_BRANCH_KEY] = own;
    return true;
  }
}
