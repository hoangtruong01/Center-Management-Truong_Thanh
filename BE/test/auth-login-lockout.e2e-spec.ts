/**
 * SEC-03 (3.3): 5 lần đăng nhập sai trong 15 phút → khoá 15 phút theo email (mọi IP).
 * 429 AUTH_TOO_MANY_ATTEMPTS + retryAfter + header Retry-After.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import {
  LoginAttempt,
  LoginAttemptDocument,
} from '../src/auth/login-attempts/login-attempt.schema';

const PASSWORD = 'Test123!';
const WRONG = 'SaiMatKhau1';
const LOCK_SECONDS = 15 * 60;

describe('Khoá đăng nhập khi sai nhiều lần (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  let attempts: Model<LoginAttemptDocument>;
  const ids: Record<string, string> = {};
  const branchA = new Types.ObjectId().toString();
  const branchB = new Types.ObjectId().toString();

  const email = (key: string) => `${key}@lockout.test`;
  const login = (body: Record<string, unknown>) =>
    request(app.getHttpServer()).post('/auth/login').send(body);
  const fail = (key: string, times: number) =>
    (async () => {
      for (let i = 0; i < times; i++) {
        await login({ email: email(key), password: WRONG }).expect(401);
      }
    })();
  const expect429 = (res: request.Response) => {
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('AUTH_TOO_MANY_ATTEMPTS');
    expect(res.body.statusCode).toBe(429);
    expect(res.body.retryAfter).toBeGreaterThan(0);
    expect(res.body.retryAfter).toBeLessThanOrEqual(LOCK_SECONDS);
    expect(res.headers['retry-after']).toBe(String(res.body.retryAfter));
    expect(res.body.message).toMatch(
      /^Đăng nhập sai quá nhiều lần\. Vui lòng thử lại sau \d+ phút$/,
    );
    expect(res.body.accessToken).toBeUndefined();
  };
  /** Giả lập thời gian trôi: lùi mốc trong DB. */
  const shiftBack = async (key: string, ms: number) => {
    const doc = await attempts.findOne({ key: email(key) }).lean();
    const $set: Record<string, Date> = {};
    if (doc?.windowStart)
      $set.windowStart = new Date(new Date(doc.windowStart).getTime() - ms);
    if (doc?.lockedUntil)
      $set.lockedUntil = new Date(new Date(doc.lockedUntil).getTime() - ms);
    await attempts.updateOne({ key: email(key) }, { $set });
  };
  const adminToken = async () =>
    (await login({ email: email('admin'), password: PASSWORD }).expect(201))
      .body.accessToken as string;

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
    attempts = app.get(getModelToken(LoginAttempt.name));

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    for (const key of [
      'admin',
      'basic',
      'expire',
      'window',
      'roles',
      'reset',
      'unlock',
      'locked',
      'success',
      'case',
    ]) {
      const u = await users.create({
        name: key,
        email: email(key),
        passwordHash,
        role: key === 'admin' ? UserRole.Admin : UserRole.Teacher,
        branchId: key === 'admin' ? undefined : branchA,
        status: key === 'locked' ? UserStatus.Locked : UserStatus.Active,
      });
      ids[key] = u._id.toString();
    }
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('4 lần sai vẫn 401; lần thứ 5 → 429; đang khoá thì mật khẩu đúng cũng 429', async () => {
    await fail('basic', 4);
    expect429(await login({ email: email('basic'), password: WRONG }));
    const locked = await login({ email: email('basic'), password: PASSWORD });
    expect429(locked);
    const doc = await attempts.findOne({ key: email('basic') }).lean();
    expect(doc?.failures).toBe(5);
    // Câu báo không lộ tài khoản có tồn tại hay không.
    expect(JSON.stringify(locked.body)).not.toMatch(/basic|teacher|tồn tại/i);
  });

  it('Email không tồn tại bị khoá y hệt (không phân biệt được với email có thật)', async () => {
    await fail('khongco', 4);
    const res = await login({ email: email('khongco'), password: WRONG });
    expect429(res);
  });

  it('Hết thời gian khoá: mật khẩu đúng đăng nhập được, bộ đếm bị xoá', async () => {
    await fail('expire', 4);
    expect429(await login({ email: email('expire'), password: WRONG }));
    await shiftBack('expire', LOCK_SECONDS * 1000 + 1000);
    await login({ email: email('expire'), password: PASSWORD }).expect(201);
    expect(await attempts.countDocuments({ key: email('expire') })).toBe(0);
  });

  it('Lần sai đầu đã quá 15 phút: đếm lại từ 1', async () => {
    await fail('window', 4);
    await shiftBack('window', 15 * 60 * 1000 + 1000);
    await fail('window', 1);
    expect(
      (await attempts.findOne({ key: email('window') }).lean())?.failures,
    ).toBe(1);
    await fail('window', 3); // tổng 4 trong cửa sổ mới, chưa khoá
    await login({ email: email('window'), password: PASSWORD }).expect(201);
  });

  it('Email viết hoa / có khoảng trắng dùng chung bộ đếm', async () => {
    for (const e of [
      'CASE@lockout.test',
      ' Case@Lockout.Test',
      'case@lockout.test',
      'cAse@lockout.TEST',
    ]) {
      await login({ email: e.trim(), password: WRONG }).expect(401);
    }
    expect429(await login({ email: 'Case@LOCKOUT.test', password: WRONG }));
  });

  it('Sai vai trò / sai cơ sở (403) và tài khoản bị khoá không tính là sai', async () => {
    for (let i = 0; i < 6; i++) {
      await login({
        email: email('roles'),
        password: PASSWORD,
        role: 'student',
      }).expect(403);
      await login({
        email: email('roles'),
        password: PASSWORD,
        role: 'teacher',
        branchId: branchB,
      }).expect(403);
    }
    expect(await attempts.countDocuments({ key: email('roles') })).toBe(0);

    for (let i = 0; i < 6; i++) {
      await login({ email: email('locked'), password: PASSWORD }).expect(401);
    }
    expect(await attempts.countDocuments({ key: email('locked') })).toBe(0);
  });

  it('Đăng nhập đúng xoá bộ đếm', async () => {
    await fail('success', 4);
    await login({ email: email('success'), password: PASSWORD }).expect(201);
    expect(await attempts.countDocuments({ key: email('success') })).toBe(0);
    await fail('success', 4); // lại được 4 lần sai, chưa khoá
  });

  it('Admin đặt lại mật khẩu → mở khoá ngay', async () => {
    const token = await adminToken();
    await fail('reset', 4);
    expect429(await login({ email: email('reset'), password: WRONG }));
    const res = await request(app.getHttpServer())
      .post(`/users/${ids.reset}/reset-password`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    await login({
      email: email('reset'),
      password: res.body.tempPassword,
    }).expect(201);
  });

  it('Admin mở khoá tài khoản (status → active) → xoá bộ đếm', async () => {
    const token = await adminToken();
    await fail('unlock', 4);
    expect429(await login({ email: email('unlock'), password: WRONG }));
    await request(app.getHttpServer())
      .patch(`/users/${ids.unlock}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: UserStatus.Active })
      .expect(200);
    await login({ email: email('unlock'), password: PASSWORD }).expect(201);
  });

  it('Collection login_attempts có TTL index trên expiresAt', async () => {
    await attempts.syncIndexes();
    const indexes = await attempts.collection.indexes();
    const ttl = indexes.find((i) => i.key?.expiresAt === 1);
    expect(ttl?.expireAfterSeconds).toBe(0);
    expect(indexes.find((i) => i.key?.key === 1)?.unique).toBe(true);
  });
});
