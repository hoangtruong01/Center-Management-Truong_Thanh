/**
 * SEC-03 (3.5): mật khẩu MỚI phải 8–128 ký tự, không phổ biến; tự đổi mật khẩu thì
 * không giống email (phần trước @ >= 4 ký tự) / SĐT. Mật khẩu cũ vẫn đăng nhập được.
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
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

const OLD = 'abc123'; // mật khẩu cũ 6 ký tự (trước 3.5)
const ADMIN_PW = 'Admin-Pass-2025';
const SHORT = 'Mật khẩu mới phải có ít nhất 8 ký tự';
const COMMON =
  'Mật khẩu này quá phổ biến, dễ bị đoán. Vui lòng chọn mật khẩu khác';
const PERSONAL = 'Mật khẩu không được giống email hoặc số điện thoại';

describe('Chính sách mật khẩu mới (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const login = (email: string, password: string) =>
    http().post('/auth/login').send({ email, password });
  const token = async (email: string, password: string) =>
    (await login(email, password).expect(201)).body.accessToken as string;
  const messages = (res: request.Response): string[] =>
    ([] as string[]).concat(res.body.message);
  const changePassword = (t: string, body: Record<string, unknown>) =>
    http()
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${t}`)
      .send(body);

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

    const seed: Array<[string, string, UserRole, string, boolean, string?]> = [
      ['admin', 'admin@policy.test', UserRole.Admin, ADMIN_PW, false],
      ['old', 'old.user@policy.test', UserRole.Student, OLD, false],
      [
        'self',
        'hoang.lan@policy.test',
        UserRole.Student,
        OLD,
        false,
        '0912345678',
      ],
      ['forced', 'forced@policy.test', UserRole.Student, OLD, true],
    ];
    for (const [key, email, role, pw, mustChangePassword, phone] of seed) {
      const u = await users.create({
        name: key,
        email,
        phone,
        passwordHash: await bcrypt.hash(pw, 10),
        role,
        status: UserStatus.Active,
        mustChangePassword,
      });
      ids[key] = u._id.toString();
    }
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('Mật khẩu cũ 6 ký tự vẫn đăng nhập được', async () => {
    await login('old.user@policy.test', OLD).expect(201);
  });

  it('Tự đổi mật khẩu: quá ngắn / phổ biến / giống email / trùng SĐT → 400 kèm câu tiếng Việt', async () => {
    const t = await token('hoang.lan@policy.test', OLD);
    const cases: Array<[string, string]> = [
      ['Ab3$xyz', SHORT],
      ['12345678', COMMON],
      ['MatKhau123', COMMON],
      ['Hoang.Lan-2025', PERSONAL],
      ['0912345678', PERSONAL],
    ];
    for (const [newPassword, msg] of cases) {
      const res = await changePassword(t, {
        currentPassword: OLD,
        newPassword,
      }).expect(400);
      expect(messages(res)).toContain(msg);
    }
    // Sai mật khẩu hiện tại: báo lỗi đó trước, không lộ gì về email/SĐT.
    const wrong = await changePassword(t, {
      currentPassword: 'SaiMatKhau1',
      newPassword: 'Hoang.Lan-2025',
    }).expect(400);
    expect(wrong.body.message).toBe('Mật khẩu hiện tại không đúng');
    // Mật khẩu hợp lệ: 8+ ký tự, chỉ chữ thường cũng được (không ép kiểu ký tự).
    await changePassword(t, {
      currentPassword: OLD,
      newPassword: 'hoabinhxanh',
    }).expect(201);
    await login('hoang.lan@policy.test', 'hoabinhxanh').expect(201);
  });

  it('Lần đổi bắt buộc cũng áp chính sách', async () => {
    const t = await token('forced@policy.test', OLD);
    const res = await changePassword(t, { newPassword: 'abc1234' }).expect(400);
    expect(messages(res)).toContain(SHORT);
    await changePassword(t, { newPassword: 'Ban-Mai-Xanh-7' }).expect(201);
  });

  it('Admin tạo / đặt mật khẩu yếu → 400; không gửi mật khẩu → mật khẩu tạm', async () => {
    const t = await token('admin@policy.test', ADMIN_PW);
    const weak = await http()
      .post('/users')
      .set('Authorization', `Bearer ${t}`)
      .send({
        name: 'Yếu',
        email: 'weak@policy.test',
        password: '123456',
        role: 'student',
      })
      .expect(400);
    expect(messages(weak)).toContain(SHORT);

    const common = await http()
      .patch(`/users/${ids.old}`)
      .set('Authorization', `Bearer ${t}`)
      .send({ password: 'password123' })
      .expect(400);
    expect(messages(common)).toContain(COMMON);

    const created = await http()
      .post('/users')
      .set('Authorization', `Bearer ${t}`)
      .send({ name: 'Tạm', email: 'temp@policy.test', role: 'student' })
      .expect(201);
    expect(created.body.tempPassword?.length).toBeGreaterThanOrEqual(8);
  });

  it('Đăng ký công khai / qua lời mời với mật khẩu yếu → 400', async () => {
    const reg = await http()
      .post('/auth/register')
      .send({
        name: 'Học sinh',
        email: 'reg@policy.test',
        password: 'iloveyou',
      })
      .expect(400);
    expect(messages(reg)).toContain(COMMON);

    const invite = await http()
      .post('/auth/register/by-invite')
      .send({
        token: 'bat-ky',
        name: 'Học sinh',
        email: 'inv@policy.test',
        password: 'abc12',
      })
      .expect(400);
    expect(messages(invite)).toContain(SHORT);
  });
});
