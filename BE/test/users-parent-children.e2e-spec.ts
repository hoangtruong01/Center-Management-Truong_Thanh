/**
 * Con của phụ huynh chỉ theo childrenIds + childEmail (chính sách SEC-04).
 * Trước đây ghép thêm theo SĐT, tên (regex không escape) và số trong parentCode
 * => PH tự đổi SĐT/tên qua /users/me/profile là xem được hồ sơ HS khác.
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

describe('Con của phụ huynh: chỉ childrenIds + childEmail (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const childrenOf = (who: string, parentKey = who) =>
    http().get(`/users/parent/${ids[parentKey]}/children`).set(as(who));
  const names = (body: Array<{ name: string }>) => body.map((c) => c.name);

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
    const make = async (key: string, extra: Partial<User>) => {
      const u = await users.create({
        name: key,
        email: `${key}@pc.test`,
        passwordHash,
        status: UserStatus.Active,
        ...extra,
      });
      ids[key] = u._id.toString();
    };

    await make('admin', { role: UserRole.Admin });
    // Con thật: s1 qua childEmail, s4 qua childrenIds.
    await make('s1', {
      role: UserRole.Student,
      studentCode: 'HS0001',
      phone: '0900000001',
      parentPhone: '0900000099',
      hasScholarship: true,
      scholarshipPercent: 30,
    });
    await make('s4', { role: UserRole.Student, studentCode: 'HS0004' });
    // HS khác: chỉ "khớp" theo SĐT phụ huynh / tên phụ huynh / số trong mã.
    await make('s2', {
      role: UserRole.Student,
      studentCode: 'HS0002',
      parentPhone: '0911111111',
    });
    await make('s3', {
      role: UserRole.Student,
      studentCode: 'HS0007',
      parentName: 'Nguyen Van A',
    });
    await make('p1', {
      role: UserRole.Parent,
      childEmail: '  S1@PC.TEST ',
      childrenIds: [] as string[],
      parentCode: 'PH0007',
      phone: '0911111111',
      name: 'Nguyen Van A',
    } as Partial<User>);
    await users.updateOne({ _id: ids.p1 }, { $set: { childrenIds: [ids.s4] } });
    await make('p2', { role: UserRole.Parent, childEmail: 's2@pc.test' });

    for (const who of ['admin', 'p1', 'p2']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${who}@pc.test`, password: PASSWORD });
      tokens[who] = res.body.accessToken;
      expect(tokens[who]).toBeTruthy();
    }
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('PH chỉ thấy con theo childEmail (trước) + childrenIds; không ghép SĐT/tên/mã', async () => {
    const res = await childrenOf('p1').expect(200);
    // p1 có phone = parentPhone của s2, name = parentName của s3, parentCode PH0007 ~ HS0007.
    expect(names(res.body)).toEqual(['s1', 's4']);
  });

  it('PH nhận đúng các trường app cần, không có SĐT phụ huynh / học bổng', async () => {
    const res = await childrenOf('p1').expect(200);
    expect(res.body[0]).toEqual({
      learningStatus: 'active',
      learningStatusAt: null,
      expectedReturnAt: null,
      _id: ids.s1,
      name: 's1',
      email: 's1@pc.test',
      phone: '0900000001',
      studentCode: 'HS0001',
      status: UserStatus.Active,
      linkSource: 'email',
    });
    expect(res.body[1].linkSource).toBe('admin');
  });

  it('PH đổi tên thành ".*" và SĐT trùng SĐT phụ huynh HS khác: vẫn chỉ thấy con mình', async () => {
    await http()
      .patch('/users/me/profile')
      .set(as('p1'))
      .send({ name: '.*', phone: '0900000099' })
      .expect(200);
    const res = await childrenOf('p1').expect(200);
    expect(names(res.body)).toEqual(['s1', 's4']);
  });

  it('PH hỏi id PH khác / id sai => 404 Không tìm thấy dữ liệu', async () => {
    for (const path of [
      `/users/parent/${ids.p1}/children`,
      '/users/parent/abc/children',
      `/users/parent/${new Types.ObjectId().toString()}/children`,
    ]) {
      const res = await http().get(path).set(as('p2')).expect(404);
      expect(res.body.message).toBe('Không tìm thấy dữ liệu');
    }
  });

  it('child-by-email: PH chỉ tìm được con mình; HS khác / thiếu email => 404', async () => {
    const own = await http()
      .get('/users/child-by-email?email=S1@pc.test')
      .set(as('p1'))
      .expect(200);
    expect(own.body._id).toBe(ids.s1);
    expect(own.body.parentPhone).toBeUndefined();
    expect(own.body.hasScholarship).toBeUndefined();

    const viaIds = await http()
      .get('/users/child-by-email?email=s4@pc.test')
      .set(as('p1'))
      .expect(200);
    expect(viaIds.body._id).toBe(ids.s4);

    for (const q of ['?email=s2@pc.test', '?email=s3@pc.test', '']) {
      await http().get(`/users/child-by-email${q}`).set(as('p1')).expect(404);
    }
  });

  it('Admin: xem con của bất kỳ PH (đầy đủ hồ sơ), cùng quy tắc ghép', async () => {
    const res = await childrenOf('admin', 'p1').expect(200);
    expect(names(res.body)).toEqual(['s1', 's4']);
    expect(res.body[0].parentPhone).toBe('0900000099');
    await http()
      .get(`/users/parent/${new Types.ObjectId().toString()}/children`)
      .set(as('admin'))
      .expect(404);
    const any = await http()
      .get('/users/child-by-email?email=s2@pc.test')
      .set(as('admin'))
      .expect(200);
    expect(any.body._id).toBe(ids.s2);
  });
});
