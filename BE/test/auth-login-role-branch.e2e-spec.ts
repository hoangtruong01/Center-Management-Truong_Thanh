/**
 * SEC-03 (3.4): vai trò/cơ sở kiểm trong POST /auth/login, SAU khi mật khẩu đúng.
 * validate-login (dò được vai trò không cần mật khẩu) luôn trả {valid:true}.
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

const PASSWORD = 'Test123!';
const ROLE_MSG = 'Tài khoản không đăng nhập được ở mục này';
const BRANCH_MSG = 'Tài khoản không đăng nhập được ở cơ sở này';

describe('POST /auth/login: kiểm vai trò và cơ sở (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  const branchA = new Types.ObjectId().toString();
  const branchB = new Types.ObjectId().toString();

  const login = (body: Record<string, unknown>) =>
    request(app.getHttpServer()).post('/auth/login').send(body);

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

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const seed: Array<[string, UserRole, string | undefined]> = [
      ['teacher', UserRole.Teacher, branchA],
      ['admin', UserRole.Admin, branchA],
      ['nobranch', UserRole.Student, undefined],
    ];
    for (const [key, role, branchId] of seed) {
      await users.create({
        name: key,
        email: `${key}@login.test`,
        passwordHash,
        role,
        branchId,
        status: UserStatus.Active,
      });
    }
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('App cũ (không gửi role/branchId): đăng nhập như trước', async () => {
    const res = await login({
      email: 'teacher@login.test',
      password: PASSWORD,
    }).expect(201);
    expect(res.body.accessToken).toBeTruthy();
  });

  it('Đúng vai trò + đúng cơ sở: 201', async () => {
    const res = await login({
      email: 'teacher@login.test',
      password: PASSWORD,
      role: 'teacher',
      branchId: branchA,
    }).expect(201);
    expect(res.body.accessToken).toBeTruthy();
  });

  it('Sai vai trò: 403 AUTH_ROLE_MISMATCH, không cấp token, không nêu vai trò thật', async () => {
    const res = await login({
      email: 'teacher@login.test',
      password: PASSWORD,
      role: 'student',
      branchId: branchA,
    }).expect(403);
    expect(res.body).toEqual({
      statusCode: 403,
      code: 'AUTH_ROLE_MISMATCH',
      message: ROLE_MSG,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/teacher|Giáo viên/i);
  });

  it('Sai cơ sở: 403 AUTH_BRANCH_MISMATCH, không cấp token', async () => {
    const res = await login({
      email: 'teacher@login.test',
      password: PASSWORD,
      role: 'teacher',
      branchId: branchB,
    }).expect(403);
    expect(res.body).toEqual({
      statusCode: 403,
      code: 'AUTH_BRANCH_MISMATCH',
      message: BRANCH_MSG,
    });
  });

  it('Admin: không kiểm cơ sở', async () => {
    await login({
      email: 'admin@login.test',
      password: PASSWORD,
      role: 'admin',
      branchId: branchB,
    }).expect(201);
  });

  it('Tài khoản chưa gắn cơ sở: không kiểm cơ sở', async () => {
    await login({
      email: 'nobranch@login.test',
      password: PASSWORD,
      role: 'student',
      branchId: branchB,
    }).expect(201);
  });

  it('Sai mật khẩu kèm vai trò/cơ sở sai: vẫn 401 như cũ (không lộ vai trò)', async () => {
    const res = await login({
      email: 'teacher@login.test',
      password: 'SaiMatKhau1',
      role: 'student',
      branchId: branchB,
    }).expect(401);
    // Cùng mã với email không có, không phải mã sai vai trò hay sai cơ sở.
    expect(res.body.code).toBe('AUTH_INVALID_CREDENTIALS');
    await login({
      email: 'khongco@login.test',
      password: 'SaiMatKhau1',
      role: 'student',
    }).expect(401);
  });

  it('role / branchId sai định dạng: 400', async () => {
    await login({
      email: 'teacher@login.test',
      password: PASSWORD,
      role: 'superadmin',
    }).expect(400);
    await login({
      email: 'teacher@login.test',
      password: PASSWORD,
      branchId: 'abc',
    }).expect(400);
  });

  it('validate-login: luôn {valid:true}, kể cả sai vai trò / sai cơ sở / email không có', async () => {
    for (const body of [
      { email: 'teacher@login.test', role: 'student', branchId: branchB },
      { email: 'teacher@login.test', role: 'teacher', branchId: branchA },
      { email: 'khongco@login.test', role: 'admin', branchId: branchA },
    ]) {
      const res = await request(app.getHttpServer())
        .post('/auth/validate-login')
        .send(body)
        .expect(201);
      expect(res.body).toEqual({ valid: true });
    }
  });
});
