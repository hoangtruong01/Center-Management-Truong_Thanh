import { Injectable, NestMiddleware } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import type { NextFunction, Request, Response } from 'express';
import { Model, isValidObjectId } from 'mongoose';
import { UserRole } from '../common/enums/role.enum';
import { User, UserDocument } from '../users/schemas/user.schema';
import { MaintenanceService } from './maintenance.service';

/** Các route vẫn mở khi bảo trì. Đăng nhập và làm mới token tự kiểm vai trò trong AuthService. */
const OPEN_ROUTES = new Set([
  'GET /',
  'GET /health',
  'GET /app/config',
  'POST /auth/login',
  'POST /auth/refresh',
  'POST /auth/logout',
  'POST /auth/forgot-password',
  'POST /auth/validate-login', // app bản cũ gọi trước khi đăng nhập
  'GET /branches', // màn đăng nhập cần danh sách cơ sở
  'POST /payments/payos/webhook',
  'GET /payments/payos/return', // trình duyệt được PayOS chuyển thẳng về đây
]);

/**
 * PLT-20: khi bảo trì, mọi API trả 503 cho người không phải admin. Chạy trước mọi guard nên route mới
 * tự được chặn.
 */
@Injectable()
export class MaintenanceMiddleware implements NestMiddleware {
  constructor(
    private readonly maintenance: MaintenanceService,
    private readonly jwt: JwtService,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
  ) {}

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    const path =
      req.originalUrl.split('?')[0].replace(/\/+$/, '').toLowerCase() || '/';
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    if (method === 'OPTIONS' || OPEN_ROUTES.has(`${method} ${path}`)) {
      return next();
    }
    const status = await this.maintenance.current();
    if (!status.enabled || (await this.isAdmin(req))) return next();
    res.setHeader('Cache-Control', 'no-store');
    throw this.maintenance.closedError(status);
  }

  /**
   * Chỉ hỏi "có phải admin không". Token hết hạn hoặc đã thu hồi của admin vẫn cho qua để guard phía
   * sau trả 401 như thường, client làm mới token được.
   */
  private async isAdmin(req: Request): Promise<boolean> {
    const token = /^Bearer\s+(\S+)$/i.exec(
      req.headers.authorization ?? '',
    )?.[1];
    if (!token) return false;
    let sub: unknown;
    try {
      ({ sub } = this.jwt.verify<{ sub?: unknown }>(token, {
        secret: process.env.JWT_SECRET,
        ignoreExpiration: true,
      }));
    } catch {
      return false;
    }
    if (!isValidObjectId(sub)) return false;
    return !!(await this.users.exists({ _id: sub, role: UserRole.Admin }));
  }
}
