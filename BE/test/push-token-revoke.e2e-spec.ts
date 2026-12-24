/**
 * SEC-03: thu hồi phiên (tự đổi mật khẩu, admin reset/đặt mật khẩu, khoá, logout-all)
 * xoá TOÀN BỘ push token của user: máy đã bị đăng xuất không nhận thông báo đẩy nữa.
 * Lần đổi mật khẩu bắt buộc và sửa thông tin khác không xoá.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import {
  PushToken,
  PushTokenDocument,
} from '../src/push/schemas/push-token.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

const PASSWORD = 'Test123!';
const NEW_PASSWORD = 'Ban-Mai-Xanh-7';

describe('Thu hồi phiên xoá push token (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  let pushTokens: Model<PushTokenDocument>;
  const ids: Record<string, string> = {};
  let n = 0;

  const http = () => request(app.getHttpServer());
  const email = (key: string) => `${key}@push-revoke.test`;
  const token = async (key: string, password = PASSWORD) =>
    (
      await http()
        .post('/auth/login')
        .send({ email: email(key), password })
        .expect(201)
    ).body.accessToken as string;
  /** 2 thiết bị cho mỗi user. */
  const seedDevices = async (key: string) => {
    for (let i = 0; i < 2; i++) {
      n++;
      await pushTokens.create({
        token: `ExponentPushToken[revoke-${n}]`,
        userId: ids[key],
        platform: i === 0 ? 'android' : 'ios',
        deviceId: `device-${n}`,
      });
    }
  };
  const devices = (key: string) =>
    pushTokens.countDocuments({ userId: ids[key] });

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
    pushTokens = app.get(getModelToken(PushToken.name));

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    for (const key of [
      'admin',
      'bystander',
      'self',
      'forced',
      'reset',
      'patchpw',
      'lock',
      'all',
      'rename',
    ]) {
      const u = await users.create({
        name: key,
        email: email(key),
        passwordHash,
        role: key === 'admin' ? UserRole.Admin : UserRole.Student,
        status: UserStatus.Active,
        mustChangePassword: key === 'forced',
      });
      ids[key] = u._id.toString();
    }
    for (const key of Object.keys(ids)) await seedDevices(key);
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  afterEach(async () => {
    // Người khác không bị ảnh hưởng.
    expect(await devices('bystander')).toBe(2);
  });

  it('Tự đổi mật khẩu: xoá mọi push token của user', async () => {
    const t = await token('self');
    await http()
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${t}`)
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
      .expect(201);
    expect(await devices('self')).toBe(0);
  });

  it('Lần đổi mật khẩu bắt buộc: KHÔNG xoá', async () => {
    const t = await token('forced');
    await http()
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${t}`)
      .send({ newPassword: NEW_PASSWORD })
      .expect(201);
    expect(await devices('forced')).toBe(2);
  });

  it('Admin đặt lại mật khẩu: xoá', async () => {
    const t = await token('admin');
    await http()
      .post(`/users/${ids.reset}/reset-password`)
      .set('Authorization', `Bearer ${t}`)
      .expect(201);
    expect(await devices('reset')).toBe(0);
    expect(await devices('admin')).toBe(2);
  });

  it('Admin đặt mật khẩu qua PATCH: xoá', async () => {
    const t = await token('admin');
    await http()
      .patch(`/users/${ids.patchpw}`)
      .set('Authorization', `Bearer ${t}`)
      .send({ password: NEW_PASSWORD })
      .expect(200);
    expect(await devices('patchpw')).toBe(0);
  });

  it('Admin khoá tài khoản: xoá; mở khoá không tạo lại', async () => {
    const t = await token('admin');
    await http()
      .patch(`/users/${ids.lock}`)
      .set('Authorization', `Bearer ${t}`)
      .send({ status: UserStatus.Locked })
      .expect(200);
    expect(await devices('lock')).toBe(0);
    await http()
      .patch(`/users/${ids.lock}`)
      .set('Authorization', `Bearer ${t}`)
      .send({ status: UserStatus.Active })
      .expect(200);
    expect(await devices('lock')).toBe(0);
  });

  it('POST /auth/logout-all: xoá', async () => {
    const t = await token('all');
    await http()
      .post('/auth/logout-all')
      .set('Authorization', `Bearer ${t}`)
      .expect(201);
    expect(await devices('all')).toBe(0);
  });

  it('Sửa thông tin khác (tên): KHÔNG xoá', async () => {
    const t = await token('admin');
    await http()
      .patch(`/users/${ids.rename}`)
      .set('Authorization', `Bearer ${t}`)
      .send({ name: 'Tên mới' })
      .expect(200);
    expect(await devices('rename')).toBe(2);
  });

  it('Máy vừa tự đổi mật khẩu đăng ký lại push bằng token mới được', async () => {
    // Sau test đầu, 'self' đã đổi mật khẩu: đăng nhập lại + đăng ký lại như app mới làm.
    const t = await token('self', NEW_PASSWORD);
    await http()
      .post('/push/tokens')
      .set('Authorization', `Bearer ${t}`)
      .send({
        token: 'ExponentPushToken[revoke-again]',
        platform: 'android',
        deviceId: 'device-again',
      })
      .expect(201);
    expect(await devices('self')).toBe(1);
  });
});
