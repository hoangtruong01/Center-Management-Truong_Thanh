import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, RequestMethod } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { AppModule } from '../src/app.module';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { ROLES_KEY } from '../src/common/decorators/roles.decorator';
import { ANY_ROLE_KEY } from '../src/common/decorators/any-role.decorator';

/**
 * SEC-04 (e): mọi route sau JwtAuthGuard phải khai báo rõ ai được gọi:
 * @Roles(...) hoặc @AnyRole(). Thiếu khai báo chính là nguyên nhân của G4b-1
 * (tài chính lớp mở cho mọi người đã đăng nhập).
 *
 * KNOWN_UNMARKED là danh sách route CHƯA đánh dấu tại thời điểm thêm test.
 * - Route MỚI thiếu khai báo => test đỏ.
 * - Khi đã đánh dấu một route trong danh sách => xoá dòng đó (test đỏ nếu quên xoá),
 *   để danh sách chỉ có thể ngắn dần.
 */
const KNOWN_UNMARKED: string[] = [
  // Chủ: tab BE (xem BE/docs/sec-04-phan-quyen.md). Đánh dấu xong route nào thì xoá dòng đó.
  'DELETE /notifications',
  'DELETE /notifications/:id',
  'GET /admin/finance/class-health',
  'GET /assessments',
  'GET /assignments/:id',
  'GET /assignments/class/:classId',
  'GET /attendance',
  'GET /attendance/session/:sessionId',
  'GET /attendance/statistics',
  'GET /attendance/streak',
  'GET /branches/:id',
  'GET /chat/available-users',
  'GET /chat/conversations',
  'GET /chat/messages',
  'GET /classes',
  'GET /classes/:id',
  'GET /documents/:id',
  'GET /documents/:id/file',
  'GET /documents/community',
  'GET /goals',
  'GET /grades/class/:classId/ranking',
  'GET /grades/leaderboard',
  'GET /grades/student/:studentId',
  'GET /grades/student/:studentId/class/:classId',
  'GET /grades/student/:studentId/class/:classId/rank',
  'GET /grades/student/:studentId/stats',
  'GET /notifications',
  'GET /payment-requests/:id',
  'GET /sessions',
  'GET /sessions/:id',
  'GET /sessions/my-sessions',
  'GET /sessions/schedule',
  'GET /sessions/student/:studentId',
  'GET /sessions/teacher/:teacherId',
  'GET /submissions/:id',
  'GET /submissions/student/:studentId',
  'GET /submissions/student/:studentId/stats',
  'GET /tuition',
  'PATCH /documents/:id/download',
  'PATCH /notifications/:id/read',
  'PATCH /notifications/read-all',
  'POST /chat/mark-as-read',
  'POST /chat/messages',
  'POST /chat/test-message',
];

type Route = { key: string; marked: boolean; jwt: boolean };

function collectRoutes(app: INestApplication): Route[] {
  const container = app.get(ModulesContainer);
  const routes: Route[] = [];
  for (const mod of container.values()) {
    for (const wrapper of mod.controllers.values()) {
      const ctrl = wrapper.metatype as (new (...a: unknown[]) => unknown) | null;
      if (!ctrl || typeof ctrl !== 'function') continue;
      const base = String(Reflect.getMetadata(PATH_METADATA, ctrl) ?? '');
      const classGuards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, ctrl) ?? [];
      const classRoles = Reflect.getMetadata(ROLES_KEY, ctrl);
      const classAny = Reflect.getMetadata(ANY_ROLE_KEY, ctrl);
      const proto = ctrl.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(proto)) {
        if (name === 'constructor') continue;
        const handler = proto[name];
        if (typeof handler !== 'function') continue;
        const path = Reflect.getMetadata(PATH_METADATA, handler);
        if (path === undefined) continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod;
        const guards: unknown[] = [
          ...classGuards,
          ...((Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[]) ?? []),
        ];
        const jwt = guards.some(
          (g) => g === JwtAuthGuard || (typeof g === 'function' && g.prototype instanceof JwtAuthGuard),
        );
        const roles = Reflect.getMetadata(ROLES_KEY, handler) ?? classRoles;
        const any = Reflect.getMetadata(ANY_ROLE_KEY, handler) ?? classAny;
        const marked = (Array.isArray(roles) && roles.length > 0) || any === true;
        const full = `/${[base, String(path)].filter((p) => p && p !== '/').join('/')}`.replace(/\/+/g, '/');
        routes.push({ key: `${RequestMethod[method]} ${full}`, marked, jwt });
      }
    }
  }
  return routes;
}

describe('Route inventory (SEC-04)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET ??= 'test-secret';
    process.env.REFRESH_JWT_SECRET ??= 'test-refresh';
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('mọi route sau JwtAuthGuard có @Roles hoặc @AnyRole (trừ danh sách đã biết)', () => {
    const routes = collectRoutes(app);
    expect(routes.length).toBeGreaterThan(50);

    const unmarked = routes
      .filter((r) => r.jwt && !r.marked)
      .map((r) => r.key)
      .sort();
    const known = new Set(KNOWN_UNMARKED);

    const added = unmarked.filter((k) => !known.has(k));
    const fixed = KNOWN_UNMARKED.filter((k) => !unmarked.includes(k));

    if (added.length || fixed.length) {
      const msg = [
        added.length
          ? `Route mới thiếu @Roles/@AnyRole (thêm khai báo vào controller):\n  ${added.join('\n  ')}`
          : '',
        fixed.length
          ? `Route đã được đánh dấu, hãy XOÁ khỏi KNOWN_UNMARKED:\n  ${fixed.join('\n  ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');
      throw new Error(msg);
    }
  });
});
