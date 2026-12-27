/**
 * Mã lỗi của màn đăng nhập và của tài khoản trùng email/SĐT.
 * Người chưa nhập đúng mật khẩu không được biết tài khoản có tồn tại, bị khoá hay chờ duyệt.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import * as ExcelJS from 'exceljs';
import { AppModule } from '../src/app.module';
import { AppValidationPipe } from '../src/common/validation';

const PASSWORD = 'Test123!';
const email = (key: string) => `${key}@codes.test`;
const PHONE = '0901000001';

describe('Mã lỗi đăng nhập và tài khoản trùng (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let admin: string;
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const http = () => request(app.getHttpServer());
  const login = (key: string, password = PASSWORD) =>
    http()
      .post('/auth/login')
      .send({ email: email(key), password });
  const asAdmin = (method: 'post' | 'patch', url: string, body: object) =>
    http()[method](url).set('Authorization', `Bearer ${admin}`).send(body);
  const exists = (...fields: string[]) => ({
    statusCode: 409,
    code: 'USER_EXISTS',
    message: 'User already exists',
    fields,
  });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();
    await m('User').init();
    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    await m('User').create(
      ['active', 'locked', 'pending', 'admin'].map((key) => ({
        name: key,
        email: email(key),
        role: key === 'admin' ? 'admin' : 'student',
        status: key === 'admin' ? 'active' : key,
        phone: key === 'active' ? PHONE : undefined,
        passwordHash,
      })),
    );
    admin = (await login('admin').expect(201)).body.accessToken as string;
  });
  beforeEach(() => m('LoginAttempt').deleteMany({}));
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('POST /auth/login', () => {
    it.each([
      ['locked', 'AUTH_ACCOUNT_LOCKED'],
      ['pending', 'AUTH_ACCOUNT_PENDING'],
    ])(
      'đúng mật khẩu, tài khoản %s => 401 %s, giữ câu cũ, không cấp token, không đếm là sai',
      async (key, code) => {
        const res = await login(key).expect(401);
        expect(res.body).toEqual({
          statusCode: 401,
          code,
          message: 'User is not active',
          error: 'Unauthorized',
        });
        expect(await m('LoginAttempt').countDocuments()).toBe(0);
      },
    );

    it('chưa đúng mật khẩu: tài khoản hoạt động, bị khoá, chờ duyệt hay không có đều trả y hệt nhau và đếm như nhau', async () => {
      const keys = ['active', 'locked', 'pending', 'khongco'];
      const compare = jest.spyOn(
        jest.requireActual<typeof bcrypt>('bcrypt'),
        'compare',
      );
      for (const key of keys) {
        const res = await login(key, 'SaiMatKhau1').expect(401);
        expect(res.body).toEqual({
          statusCode: 401,
          code: 'AUTH_INVALID_CREDENTIALS',
          message: 'Invalid credentials',
          error: 'Unauthorized',
        });
        expect(
          await m('LoginAttempt').findOne({ key: email(key) }),
        ).toMatchObject({ failures: 1 });
      }
      // Email không có cũng phải so mật khẩu một lần: trả lời nhanh hơn là lộ.
      expect(
        compare.mock.calls.map(([, hash]) => bcrypt.getRounds(hash)),
      ).toEqual(keys.map(() => 10));
    });

    it('tài khoản không có mật khẩu: như sai mật khẩu', async () => {
      await m('User').collection.insertOne({
        name: 'x',
        email: email('khongmk'),
        role: 'student',
        status: 'active',
      });
      const res = await login('khongmk').expect(401);
      expect(res.body.code).toBe('AUTH_INVALID_CREDENTIALS');
    });
  });

  describe('trùng email hoặc SĐT', () => {
    const body = (extra: object) => ({
      name: 'Mới',
      email: email('moi'),
      role: 'teacher',
      password: 'Test1234!',
      ...extra,
    });
    afterEach(() => m('User').deleteMany({ name: 'Mới' }));

    it.each<[string, object, string[]]>([
      ['email, khác hoa thường', { email: 'Active@codes.test' }, ['email']],
      ['SĐT', { phone: PHONE }, ['phone']],
      ['cả hai', { email: email('locked'), phone: PHONE }, ['email', 'phone']],
    ])(
      'admin tạo tài khoản trùng %s => 409 nói rõ ô trùng',
      async (_name, extra, fields) => {
        const res = await asAdmin('post', '/users', body(extra)).expect(409);
        expect(res.body).toEqual(exists(...fields));
        expect(await m('User').countDocuments({ name: 'Mới' })).toBe(0);
      },
    );

    it('nhiều admin tạo cùng email một lúc: một người được, còn lại 409 (trước là 500)', async () => {
      const all = await Promise.all(
        [1, 2, 3, 4].map(() => asAdmin('post', '/users', body({}))),
      );
      expect(all.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
      for (const res of all.filter((r) => r.status === 409))
        expect(res.body).toEqual(exists('email'));
    });

    it('admin sửa thành email hoặc SĐT của người khác => 409 (trước là 500); của chính mình thì được', async () => {
      const id = (await asAdmin('post', '/users', body({})).expect(201)).body
        ._id as string;
      const patch = (dto: object) => asAdmin('patch', `/users/${id}`, dto);
      expect((await patch({ phone: PHONE }).expect(409)).body).toEqual(
        exists('phone'),
      );
      expect(
        (await patch({ email: email('active') }).expect(409)).body,
      ).toEqual(exists('email'));
      await patch({ email: email('moi'), phone: '0901000002' }).expect(200);
    });

    it('nhập Excel: báo đúng là trùng email hay SĐT', async () => {
      const book = new ExcelJS.Workbook();
      const sheet = book.addWorksheet('DS');
      sheet.addRow(['Họ tên', 'Email', 'Số điện thoại']);
      sheet.addRow(['Mới', email('active'), '0901000003']);
      sheet.addRow(['Mới', email('moi'), PHONE]);
      const res = await http()
        .post('/imports/users')
        .set('Authorization', `Bearer ${admin}`)
        .field('role', 'student')
        .field('branchId', new Types.ObjectId().toString())
        .attach('file', Buffer.from(await book.xlsx.writeBuffer()), 'ds.xlsx');
      expect(
        (res.body.results as { error?: string }[]).map((r) => r.error),
      ).toEqual([
        `Email đã tồn tại: ${email('active')}`,
        `Số điện thoại đã tồn tại: ${PHONE}`,
      ]);
    });

    it('đăng ký công khai và theo lời mời: trùng hay không đều trả y hệt nhau, kể cả gửi cùng lúc', async () => {
      const register = (extra: object) => {
        const { role: _role, ...dto } = body(extra);
        return http().post('/auth/register').send(dto);
      };
      const hash = jest.spyOn(
        jest.requireActual<typeof bcrypt>('bcrypt'),
        'hash',
      );
      const fresh = await register({}).expect(201);
      for (const extra of [
        { email: email('active') },
        { email: email('khac'), phone: PHONE },
      ])
        expect((await register(extra).expect(201)).body).toEqual(fresh.body);
      // Email đã có tài khoản vẫn băm mật khẩu: trả lời nhanh hơn là lộ.
      expect(hash).toHaveBeenCalledTimes(3);
      // Hai lượt là vừa đủ giới hạn 5 lượt đăng ký mỗi phút.
      const all = await Promise.all(
        [1, 2].map(() => register({ email: email('cungluc') })),
      );
      for (const res of all) {
        expect([res.status, res.body]).toEqual([201, fresh.body]);
      }

      const invite = await asAdmin('post', '/invites/create', {
        role: 'teacher',
        branchId: 'cs-1',
      });
      const res = await http()
        .post('/auth/register/by-invite')
        .send({
          token: invite.body.token,
          name: 'Mới',
          email: email('active'),
          password: 'Test1234!',
        });
      expect([res.status, res.body]).toEqual([201, fresh.body]);
    });
  });
});
