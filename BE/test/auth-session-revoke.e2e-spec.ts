/**
 * SEC-03 (3.2): tokenVersion: đổi mật khẩu / admin reset / khoá / logout-all
 * thu hồi mọi token cũ (401 AUTH_SESSION_REVOKED). Token cũ không có tv vẫn dùng được.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { ChatGateway } from '../src/chat/chat.gateway';

const PASSWORD = 'Test123!';
const REVOKED = {
  statusCode: 401,
  code: 'AUTH_SESSION_REVOKED',
  message: 'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại',
};

type Tokens = { accessToken: string; refreshToken: string };

describe('Thu hồi phiên bằng tokenVersion (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  let gateway: ChatGateway;
  const jwt = new JwtService();
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const login = async (key: string, password = PASSWORD): Promise<Tokens> => {
    const res = await http()
      .post('/auth/login')
      .send({ email: `${key}@revoke.test`, password })
      .expect(201);
    return res.body as Tokens;
  };
  /** Gọi 1 API cần đăng nhập: xem hồ sơ của chính mình. */
  const me = (token: string) => {
    const { sub } = jwt.decode<{ sub: string }>(token);
    return http().get(`/users/${sub}`).set('Authorization', `Bearer ${token}`);
  };
  const refresh = (refreshToken: string) =>
    http().post('/auth/refresh').send({ refreshToken });
  const tv = async (key: string) =>
    (await users.findById(ids[key]).lean())?.tokenVersion ?? 0;

  /** Token như bản BE cũ ký: không có tv. */
  const legacyTokens = async (key: string): Promise<Tokens> => {
    const u = await users.findById(ids[key]).lean();
    const payload = {
      sub: ids[key],
      email: u!.email,
      role: u!.role,
      branchId: u!.branchId,
    };
    return {
      accessToken: jwt.sign(payload, {
        secret: 'test-secret',
        expiresIn: '15m',
      }),
      refreshToken: jwt.sign(payload, {
        secret: 'test-refresh',
        expiresIn: '7d',
      }),
    };
  };

  const socketConnects = async (token: string) => {
    const s = {
      id: `sock-${Math.round(Math.random() * 1e9)}`,
      data: {},
      handshake: { auth: { token }, headers: {} },
      join: jest.fn(async () => undefined),
      leave: jest.fn(async () => undefined),
      disconnect: jest.fn(),
      emit: jest.fn(),
    };
    await gateway.handleConnection(s as never);
    return s.join.mock.calls.length > 0 && s.disconnect.mock.calls.length === 0;
  };

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.JWT_EXPIRES_IN = '15m';
    process.env.REFRESH_EXPIRES_IN = '7d';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    users = app.get(getModelToken(User.name));
    gateway = app.get(ChatGateway);
    gateway.server = {
      to: () => ({ emit: () => true }),
    } as never;

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const seed: Array<[string, UserRole, boolean]> = [
      ['admin', UserRole.Admin, false],
      ['legacy', UserRole.Student, false],
      ['self', UserRole.Student, false],
      ['forced', UserRole.Student, true],
      ['reset', UserRole.Teacher, false],
      ['locked', UserRole.Parent, false],
      ['all', UserRole.Student, false],
      ['sock', UserRole.Student, false],
    ];
    for (const [key, role, mustChangePassword] of seed) {
      const u = await users.create({
        name: key,
        email: `${key}@revoke.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
        mustChangePassword,
      });
      ids[key] = u._id.toString();
    }
    // Bản ghi cũ: không có trường tokenVersion.
    await users.collection.updateOne(
      { _id: (await users.findById(ids.legacy))!._id },
      { $unset: { tokenVersion: '' } },
    );
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('Sau deploy: token cũ không có tv + bản ghi không có tokenVersion vẫn dùng được, refresh ra token mới', async () => {
    const old = await legacyTokens('legacy');
    await me(old.accessToken).expect(200);
    const res = await refresh(old.refreshToken).expect(201);
    await me(res.body.accessToken).expect(200);
    expect(await socketConnects(old.accessToken)).toBe(true);
  });

  it('Tự đổi mật khẩu: cần currentPassword; token cũ bị thu hồi, token mới trong response dùng được', async () => {
    const before = await login('self');
    await http()
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${before.accessToken}`)
      .send({ newPassword: 'MoiMoi123' })
      .expect(400);
    await http()
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${before.accessToken}`)
      .send({ currentPassword: 'SaiSai123', newPassword: 'MoiMoi123' })
      .expect(400);
    // Đổi thất bại không thu hồi gì.
    await me(before.accessToken).expect(200);

    const res = await http()
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${before.accessToken}`)
      .send({ currentPassword: PASSWORD, newPassword: 'MoiMoi123' })
      .expect(201);
    expect(res.body.message).toBe('Đổi mật khẩu thành công');
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.refreshToken).toBeTruthy();
    expect(await tv('self')).toBe(1);

    const old = await me(before.accessToken).expect(401);
    expect(old.body).toEqual(REVOKED);
    expect((await refresh(before.refreshToken).expect(401)).body).toEqual(
      REVOKED,
    );
    await me(res.body.accessToken).expect(200);
    await refresh(res.body.refreshToken).expect(201);
  });

  it('Lần đổi bắt buộc: không cần currentPassword, KHÔNG thu hồi phiên, vẫn trả token mới', async () => {
    const before = await login('forced');
    const res = await http()
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${before.accessToken}`)
      .send({ newPassword: 'MoiMoi123' })
      .expect(201);
    expect(res.body.accessToken).toBeTruthy();
    expect(await tv('forced')).toBe(0);
    await me(before.accessToken).expect(200);
    await me(res.body.accessToken).expect(200);
    expect((await users.findById(ids.forced).lean())!.mustChangePassword).toBe(
      false,
    );
  });

  it('Admin reset mật khẩu: mọi token cũ của người đó bị thu hồi', async () => {
    const admin = await login('admin');
    const before = await login('reset');
    await http()
      .post(`/users/${ids.reset}/reset-password`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(201);
    expect((await me(before.accessToken).expect(401)).body).toEqual(REVOKED);
    await refresh(before.refreshToken).expect(401);
    // Token của admin không bị ảnh hưởng.
    await me(admin.accessToken).expect(200);
  });

  it('Khoá rồi mở khoá: token cũ vẫn bị thu hồi; mở khoá không tăng tokenVersion', async () => {
    const admin = await login('admin');
    const before = await login('locked');
    await http()
      .patch(`/users/${ids.locked}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: UserStatus.Locked })
      .expect(200);
    await me(before.accessToken).expect(401);
    const afterLock = await tv('locked');
    expect(afterLock).toBe(1);

    await http()
      .patch(`/users/${ids.locked}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: UserStatus.Active })
      .expect(200);
    expect(await tv('locked')).toBe(afterLock);
    expect((await me(before.accessToken).expect(401)).body).toEqual(REVOKED);
    // Đăng nhập lại thì dùng bình thường.
    await me((await login('locked')).accessToken).expect(200);
  });

  it('Admin sửa thông tin khác (tên) không thu hồi phiên', async () => {
    const admin = await login('admin');
    const before = await login('all');
    await http()
      .patch(`/users/${ids.all}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ name: 'Tên mới' })
      .expect(200);
    await me(before.accessToken).expect(200);
  });

  it('POST /auth/logout-all: mọi token (kể cả token gọi) hết hiệu lực; cần đăng nhập', async () => {
    await http().post('/auth/logout-all').expect(401);
    const a = await login('all');
    const b = await login('all');
    const res = await http()
      .post('/auth/logout-all')
      .set('Authorization', `Bearer ${a.accessToken}`)
      .expect(201);
    expect(res.body).toEqual({ message: 'Đã đăng xuất khỏi mọi thiết bị' });
    for (const t of [a, b]) {
      expect((await me(t.accessToken).expect(401)).body).toEqual(REVOKED);
      await refresh(t.refreshToken).expect(401);
    }
    await me((await login('all')).accessToken).expect(200);
  });

  it('Socket: token đã thu hồi không kết nối được, token mới thì được', async () => {
    const before = await login('sock');
    expect(await socketConnects(before.accessToken)).toBe(true);
    await http()
      .post('/auth/logout-all')
      .set('Authorization', `Bearer ${before.accessToken}`)
      .expect(201);
    expect(await socketConnects(before.accessToken)).toBe(false);
    expect(await socketConnects((await login('sock')).accessToken)).toBe(true);
  });
});
