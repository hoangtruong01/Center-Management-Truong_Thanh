import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { UserRole } from '../enums/role.enum';
import { toIdString } from './id.util';

/**
 * Người đang gọi API, rút gọn từ user đã xác thực. Mỗi request tạo 1 Actor:
 * AccessPolicyService dùng chính object này làm khoá cache, nên cache sống đúng 1 request.
 */
export interface Actor {
  readonly id: string;
  readonly role: UserRole;
  readonly branchId: string | null;
  /** users.childrenIds (do admin đặt). */
  readonly childrenIds: readonly string[];
  /** users.childEmail, đã lowercase + trim. */
  readonly childEmail: string | null;
}

export interface ActorSource {
  _id?: unknown;
  id?: unknown;
  role: UserRole | string;
  branchId?: unknown;
  childrenIds?: unknown[] | null;
  childEmail?: string | null;
}

export function toActor(u: ActorSource): Actor {
  const id = toIdString(u._id) ?? toIdString(u.id);
  if (!id) throw new UnauthorizedException('Invalid user identifier');
  const childEmail =
    typeof u.childEmail === 'string' && u.childEmail.trim()
      ? u.childEmail.trim().toLowerCase()
      : null;
  return Object.freeze({
    id,
    role: u.role as UserRole,
    branchId: toIdString(u.branchId),
    childrenIds: Object.freeze(
      (u.childrenIds ?? [])
        .map((c) => toIdString(c))
        .filter((c): c is string => c !== null),
    ),
    childEmail,
  });
}

/** Khoá lưu Actor trên request (Symbol để không đụng field khác). */
export const ACTOR_KEY = Symbol('authz.actor');

type RequestWithActor = {
  user?: ActorSource;
  [ACTOR_KEY]?: Actor;
};

/** Lấy (hoặc tạo 1 lần) Actor của request hiện tại. Dùng sau JwtAuthGuard. */
export function actorFromRequest(req: RequestWithActor): Actor {
  if (!req.user) throw new UnauthorizedException();
  if (!req[ACTOR_KEY]) req[ACTOR_KEY] = toActor(req.user);
  return req[ACTOR_KEY];
}

/** `@CurrentActor() actor: Actor` trong controller. */
export const CurrentActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Actor =>
    actorFromRequest(ctx.switchToHttp().getRequest<RequestWithActor>()),
);
