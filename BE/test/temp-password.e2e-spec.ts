/**
 * SEC-03 (3.1): mật khẩu tạm ngẫu nhiên thay mật khẩu mặc định dùng chung.
 * - POST /users không có password => sinh mật khẩu tạm, trả 1 lần (tempPassword).
 * - POST /users có password (web cũ) => vẫn nhận, không trả tempPassword.
 * - POST /users/:id/reset-password => mật khẩu tạm mới, mật khẩu cũ hết dùng được.
 * - POST /imports/users => mỗi dòng 1 mật khẩu tạm riêng.
 * Mọi trường hợp: mustChangePassword = true, không lưu mật khẩu dạng rõ, không cache.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import * as ExcelJS from 'exceljs';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { PASSWORD_JUST_RESET_MS } from '../src/users/users.service';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import {
  TEMP_PASSWORD_ALPHABET,
  TEMP_PASSWORD_LENGTH,
  generateTempPassword,
} from '../src/common/security/temp-password';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

describe('SEC-03 3.1: mật khẩu tạm ngẫu nhiên (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  let adminToken: string;
  let teacherToken: string;

  const http = () => request(app.getHttpServer());
  const asAdmin = { Authorization: '' };
  const login = (email: string, password: string) =>
    http().post('/auth/login').send({ email, password });

  /** Không lưu mật khẩu dạng rõ ở bất kỳ trường nào của user. */
  const expectNotStoredPlain = async (email: string, password: string) => {
    const raw = await users.collection.findOne({ email });
    expect(JSON.stringify(raw)).not.toContain(password);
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

    const passwordHash = await bcrypt.hash('Test123!', 10);
    await users.create([
      {
        name: 'Admin',
        email: 'admin@temp-pw.test',
        passwordHash,
        role: UserRole.Admin,
        status: UserStatus.Active,
      },
      {
        name: 'GV',
        email: 'teacher@temp-pw.test',
        passwordHash,
        role: UserRole.Teacher,
        status: UserStatus.Active,
      },
    ]);
    adminToken = (await login('admin@temp-pw.test', 'Test123!')).body
      .accessToken;
    teacherToken = (await login('teacher@temp-pw.test', 'Test123!')).body
      .accessToken;
    expect(adminToken).toBeTruthy();
    asAdmin.Authorization = `Bearer ${adminToken}`;
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('generateTempPassword: 12 ký tự, không có 0 O o 1 l I, đủ hoa/thường/số, không lặp', () => {
    for (const c of '0Oo1lI') expect(TEMP_PASSWORD_ALPHABET).not.toContain(c);
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const p = generateTempPassword();
      expect(p).toHaveLength(TEMP_PASSWORD_LENGTH);
      expect(p).toMatch(/^[A-Za-z2-9]+$/);
      expect(p).not.toMatch(/[0Oo1lI]/);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[2-9]/);
      seen.add(p);
    }
    expect(seen.size).toBe(500);
  });

  it('POST /users không có password: trả tempPassword 1 lần, đăng nhập được, phải đổi mật khẩu', async () => {
    const res = await http()
      .post('/users')
      .set(asAdmin)
      .send({
        name: 'HS mới',
        email: 'hs1@temp-pw.test',
        role: UserRole.Student,
      })
      .expect(201);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.passwordHash).toBeUndefined();
    expect(res.body.mustChangePassword).toBe(true);
    const temp = res.body.tempPassword as string;
    expect(temp).toHaveLength(12);

    const ok = await login('hs1@temp-pw.test', temp).expect(201);
    expect(ok.body.mustChangePassword).toBe(true);
    await expectNotStoredPlain('hs1@temp-pw.test', temp);

    // Đọc lại user không bao giờ thấy mật khẩu tạm.
    const again = await http()
      .get(`/users/${res.body._id}`)
      .set(asAdmin)
      .expect(200);
    expect(again.body.tempPassword).toBeUndefined();
  });

  it('POST /users có password (web hiện tại gửi mật khẩu viết cứng): vẫn nhận, không trả tempPassword', async () => {
    const res = await http()
      .post('/users')
      .set(asAdmin)
      .send({
        name: 'GV mới',
        email: 'gv2@temp-pw.test',
        password: 'Admin-chon-123',
        role: UserRole.Teacher,
      })
      .expect(201);
    expect(res.body.tempPassword).toBeUndefined();
    expect(res.body.mustChangePassword).toBe(true);
    await login('gv2@temp-pw.test', 'Admin-chon-123').expect(201);
  });

  it('POST /users password rỗng "" (form mobile để trống): coi như không gửi, trả tempPassword', async () => {
    const res = await http()
      .post('/users')
      .set(asAdmin)
      .send({
        name: 'HS mật khẩu rỗng',
        email: 'hs3@temp-pw.test',
        password: '',
        role: UserRole.Student,
      })
      .expect(201);
    expect(res.body.tempPassword).toHaveLength(12);
    await login('hs3@temp-pw.test', res.body.tempPassword).expect(201);
    // Mật khẩu ngắn khác rỗng vẫn bị luật độ dài chặn.
    await http()
      .post('/users')
      .set(asAdmin)
      .send({
        name: 'HS ngắn',
        email: 'hs4@temp-pw.test',
        password: '123',
        role: UserRole.Student,
      })
      .expect(400);
  });

  it('POST /users/:id/reset-password: mật khẩu tạm mới; mật khẩu cũ hết dùng; phải đổi mật khẩu', async () => {
    const created = await http()
      .post('/users')
      .set(asAdmin)
      .send({
        name: 'PH',
        email: 'ph@temp-pw.test',
        password: 'Mat-khau-cu-1',
        role: UserRole.Parent,
      })
      .expect(201);
    const id = created.body._id as string;

    const res = await http()
      .post(`/users/${id}/reset-password`)
      .set(asAdmin)
      .expect(201);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      userId: id,
      tempPassword: expect.any(String),
      mustChangePassword: true,
    });
    const temp = res.body.tempPassword as string;
    expect(temp).toHaveLength(12);

    await login('ph@temp-pw.test', 'Mat-khau-cu-1').expect(401);
    const ok = await login('ph@temp-pw.test', temp).expect(201);
    expect(ok.body.mustChangePassword).toBe(true);
    await expectNotStoredPlain('ph@temp-pw.test', temp);

    // Đặt lại lần nữa => mật khẩu khác.
    const res2 = await http()
      .post(`/users/${id}/reset-password`)
      .set(asAdmin)
      .expect(201);
    expect(res2.body.tempPassword).not.toBe(temp);
  });

  describe('admin khác vừa cấp mật khẩu tạm', () => {
    const asOther = { Authorization: '' };
    let id: string;
    const reset = (as: typeof asAdmin, body?: object) =>
      http().post(`/users/${id}/reset-password`).set(as).send(body);

    beforeAll(async () => {
      await users.create({
        name: 'Chị Lan',
        email: 'admin2@temp-pw.test',
        passwordHash: await bcrypt.hash('Test123!', 4),
        role: UserRole.Admin,
        status: UserStatus.Active,
      });
      asOther.Authorization = `Bearer ${(await login('admin2@temp-pw.test', 'Test123!')).body.accessToken}`;
    });
    beforeEach(async () => {
      await users.deleteOne({ email: 'quen@temp-pw.test' });
      id = String(
        (
          await users.create({
            name: 'HS quên',
            email: 'quen@temp-pw.test',
            passwordHash: 'x',
            role: UserRole.Student,
            status: UserStatus.Active,
          })
        )._id,
      );
    });

    it('409 kèm tên và giờ, mật khẩu đã cấp vẫn dùng được; force thì cấp lại', async () => {
      const first = (await reset(asOther).expect(201)).body.tempPassword;
      const res = await reset(asAdmin).expect(409);
      expect(res.body).toEqual({
        statusCode: 409,
        code: 'PASSWORD_JUST_RESET',
        message: expect.stringMatching(
          /^Admin Chị Lan vừa cấp mật khẩu tạm cho tài khoản này lúc \d\d:\d\d\. Nếu cấp lại, mật khẩu đó sẽ hết dùng được\.$/,
        ),
        resetAt: expect.any(String),
        resetByName: 'Chị Lan',
      });
      await login('quen@temp-pw.test', first).expect(201);

      const second = (await reset(asAdmin, { force: true }).expect(201)).body
        .tempPassword;
      await login('quen@temp-pw.test', first).expect(401);
      await login('quen@temp-pw.test', second).expect(201);
      // Giờ người cấp gần nhất là admin kia: chị Lan lại là người phải xác nhận.
      expect((await reset(asOther).expect(409)).body.resetByName).toBe('Admin');
    });

    it('cùng một admin cấp lại, hoặc đã quá 10 phút: không hỏi', async () => {
      await reset(asOther).expect(201);
      await reset(asOther).expect(201);
      await users.updateOne(
        { _id: id },
        {
          passwordResetAt: new Date(Date.now() - PASSWORD_JUST_RESET_MS - 1000),
        },
      );
      await reset(asAdmin).expect(201);
    });

    it('hai admin bấm cùng lúc: chỉ một mật khẩu được cấp và dùng được', async () => {
      const results = await Promise.all([reset(asAdmin), reset(asOther)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      const ok = results.find((r) => r.status === 201)!;
      await login('quen@temp-pw.test', ok.body.tempPassword).expect(201);
    });

    it('không lộ người cấp và giờ cấp ở các API khác; force sai kiểu => 400', async () => {
      await reset(asOther).expect(201);
      const one = await http().get(`/users/${id}`).set(asAdmin).expect(200);
      const all = await http().get('/users').set(asAdmin).expect(200);
      for (const body of [one.body, all.body])
        expect(JSON.stringify(body)).not.toContain('passwordReset');
      await reset(asOther, { force: 'có' }).expect(400);
    });
  });

  it('reset-password: id sai / không có => 404; giáo viên => 403', async () => {
    await http().post('/users/abc/reset-password').set(asAdmin).expect(404);
    await http()
      .post(`/users/${new Types.ObjectId().toString()}/reset-password`)
      .set(asAdmin)
      .expect(404);
    const target = await users.findOne({ email: 'hs1@temp-pw.test' }).lean();
    await http()
      .post(`/users/${String(target?._id)}/reset-password`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .expect(403);
  });

  it('POST /imports/users: mỗi dòng 1 mật khẩu tạm riêng, đăng nhập được', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('DS');
    ws.addRow(['Họ tên', 'Email']);
    ws.addRow(['An', 'an@temp-pw.test']);
    ws.addRow(['Bình', 'binh@temp-pw.test']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const res = await http()
      .post('/imports/users')
      .set(asAdmin)
      .field('role', 'student')
      .field('branchId', new Types.ObjectId().toString())
      .attach('file', buf, { filename: 'ds.xlsx', contentType: XLSX_MIME })
      .expect(201);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.successful).toBe(2);
    const rows = res.body.results as Array<{
      email: string;
      tempPassword: string;
    }>;
    expect(rows[0].tempPassword).toHaveLength(12);
    expect(rows[0].tempPassword).not.toBe(rows[1].tempPassword);
    for (const r of rows) {
      const ok = await login(r.email, r.tempPassword).expect(201);
      expect(ok.body.mustChangePassword).toBe(true);
      await expectNotStoredPlain(r.email, r.tempPassword);
    }
  });
});
