/**
 * ACC-01: admin gán nhiều con cho phụ huynh; phụ huynh xem được dữ liệu của mọi con.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';

const DAY = 24 * 3600_000;

describe('ACC-01: phụ huynh nhiều con (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let passwordHash: string;
  let adminToken: string;
  let adminId: string;
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const http = () => request(app.getHttpServer());
  const call = (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    url: string,
    body?: object,
    token = adminToken,
  ) => http()[method](url).set('Authorization', `Bearer ${token}`).send(body);
  const login = async (key: string): Promise<string> =>
    (
      await http()
        .post('/auth/login')
        .send({ email: `${key}@cl.test`, password: 'Test123!' })
    ).body.accessToken;
  const user = async (key: string, role: string, extra: object = {}) =>
    String(
      (
        await m('User').create({
          name: `Tên ${key}`,
          email: `${key}@cl.test`,
          passwordHash,
          role,
          status: 'active',
          ...extra,
        })
      )._id,
    );
  const links = (res: request.Response) =>
    res.body.map((c: any) => [c._id, c.linkSource]);
  const stored = async (id: string) =>
    (await m('User').collection.findOne({ _id: new Types.ObjectId(id) }))!
      .childrenIds;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    passwordHash = await bcrypt.hash('Test123!', 4);
    adminId = await user('admin', 'admin');
    adminToken = await login('admin');
  });
  beforeEach(async () => {
    await m('User').deleteMany({ _id: { $ne: adminId } });
    await m('Notification').deleteMany({});
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('gán 2 con: PH xem được điểm, lịch, chuyên cần, thanh toán của cả hai; bỏ 1 con thì mất quyền ngay', async () => {
    const ph = await user('ph', 'parent');
    const kids = [await user('a', 'student'), await user('b', 'student')];
    const token = await login('ph');
    const start = Date.now() - DAY;
    const pay: Record<string, string> = {};
    for (const kid of kids) {
      const lop = await m('ClassEntity').create({
        name: `Lớp ${kid}`,
        status: 'active',
        fee: 500000,
        studentIds: [kid],
      });
      const ses = await m('Session').create({
        classId: lop._id,
        startTime: new Date(start),
        endTime: new Date(start + 3600_000),
        status: 'approved',
      });
      await m('Attendance').create({
        sessionId: ses._id,
        studentId: kid,
        status: 'present',
      });
      await call('post', '/payment-requests/class', {
        classId: String(lop._id),
        title: 'HP',
      }).expect(201);
      pay[kid] = String(
        (await m('StudentPaymentRequest').findOne({ studentId: kid }))._id,
      );
    }
    const range = `startDate=${new Date(start - DAY).toISOString()}&endDate=${new Date().toISOString()}`;
    const urls = (kid: string) => [
      `/grades/student/${kid}`,
      `/sessions/student/${kid}?${range}`,
      `/attendance?studentId=${kid}`,
      `/attendance/statistics?studentId=${kid}`,
      `/payment-requests/${pay[kid]}`,
    ];
    const statuses = async (kid: string) => {
      const out: number[] = [];
      for (const u of urls(kid))
        out.push((await call('get', u, undefined, token)).status);
      return out;
    };
    const paidFor = async () =>
      JSON.stringify(
        (await call('get', '/payment-requests/my-children', undefined, token))
          .body,
      );

    for (const kid of kids)
      expect((await statuses(kid)).every((s) => s === 403 || s === 404)).toBe(
        true,
      );

    const res = await call('put', `/users/${ph}/children`, { childIds: kids });
    expect(res.status).toBe(200);
    expect(links(res)).toEqual(kids.map((k) => [k, 'admin']));
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    for (const kid of kids) {
      expect(await statuses(kid)).toEqual([200, 200, 200, 200, 200]);
      const schedule = await call(
        'get',
        `/sessions/student/${kid}?${range}`,
        undefined,
        token,
      );
      expect(schedule.body).toHaveLength(1);
      expect(
        (await call('get', `/attendance?studentId=${kid}`, undefined, token))
          .body,
      ).toHaveLength(1);
      expect(await paidFor()).toContain(kid);
    }

    const [a, b] = kids;
    expect(links(await call('delete', `/users/${ph}/children/${b}`))).toEqual([
      [a, 'admin'],
    ]);
    expect((await statuses(b)).every((s) => s === 403 || s === 404)).toBe(true);
    expect(await statuses(a)).toEqual([200, 200, 200, 200, 200]);
    expect(await paidFor()).not.toContain(b);
  });

  it('thêm từng con; gọi lại không đổi gì; PH nhận 1 thông báo cho mỗi con mới', async () => {
    const ph = await user('ph', 'parent');
    const [a, b] = [await user('a', 'student'), await user('b', 'student')];
    const token = await login('ph');
    for (let i = 0; i < 2; i++) {
      const res = await call('post', `/users/${ph}/children/${a}`);
      expect([res.status, links(res)]).toEqual([200, [[a, 'admin']]]);
    }
    await call('put', `/users/${ph}/children`, { childIds: [a, b, b] }).expect(
      200,
    );
    expect(await stored(ph)).toEqual([a, b]);
    const noti = await m('Notification').find().sort({ createdAt: 1 }).lean();
    expect(noti.map((n: any) => [String(n.userId), n.type])).toEqual([
      [ph, 'child_linked'],
      [ph, 'child_linked'],
    ]);
    expect(noti[0].body).toContain('Tên a');
    expect(noti[1].body).toContain('Tên b');

    const mine = await call(
      'get',
      `/users/parent/${ph}/children`,
      undefined,
      token,
    );
    expect(links(mine)).toEqual([
      [a, 'admin'],
      [b, 'admin'],
    ]);
    expect(
      links(await call('put', `/users/${ph}/children`, { childIds: [] })),
    ).toEqual([]);
    // Bỏ con không liên kết: không lỗi
    await call('delete', `/users/${ph}/children/${a}`).expect(200);
  });

  it('con theo email: linkSource email; gán thêm thành admin, không báo lại; chỉ bỏ được phần admin gán', async () => {
    const a = await user('a', 'student');
    const ph = await user('ph', 'parent', { childEmail: 'a@cl.test' });
    expect(links(await call('get', `/users/parent/${ph}/children`))).toEqual([
      [a, 'email'],
    ]);
    const byEmail = await call('delete', `/users/${ph}/children/${a}`);
    expect([byEmail.status, byEmail.body.code]).toEqual([
      409,
      'CHILD_LINKED_BY_EMAIL',
    ]);
    expect(links(await call('post', `/users/${ph}/children/${a}`))).toEqual([
      [a, 'admin'],
    ]);
    expect(await m('Notification').countDocuments()).toBe(0);
    expect(links(await call('delete', `/users/${ph}/children/${a}`))).toEqual([
      [a, 'email'],
    ]);
  });

  it('id không phải học sinh, học sinh đã lưu trữ, quá 10 con => 400 và không ghi gì', async () => {
    const ph = await user('ph', 'parent');
    const gv = await user('gv', 'teacher');
    const a = await user('a', 'student');
    const old = await user('old', 'student', {
      archivedAt: new Date(),
      status: 'locked',
    });
    const ghost = String(new Types.ObjectId());
    const put = (childIds: unknown[]) =>
      call('put', `/users/${ph}/children`, { childIds });

    let res = await put([a, gv, ghost]);
    expect([res.status, res.body.code, res.body.childIds]).toEqual([
      400,
      'CHILD_NOT_STUDENT',
      [gv, ghost],
    ]);
    for (const id of [gv, 'sai']) {
      res = await call('post', `/users/${ph}/children/${id}`);
      expect([res.status, res.body.code]).toEqual([400, 'CHILD_NOT_STUDENT']);
    }
    res = await put([a, old]);
    expect([res.status, res.body.code, res.body.childIds]).toEqual([
      400,
      'CHILD_ARCHIVED',
      [old],
    ]);
    expect((await put(['sai'])).status).toBe(400);
    expect((await call('put', `/users/${ph}/children`, {})).status).toBe(400);
    expect(await stored(ph)).toEqual([]);

    const many: string[] = [];
    for (let i = 0; i < 11; i++) many.push(await user(`k${i}`, 'student'));
    res = await put(many);
    expect([res.status, res.body.code]).toEqual([400, 'TOO_MANY_CHILDREN']);
    await put(many.slice(0, 9)).expect(200);
    const both = await Promise.all(
      many.slice(9).map((id) => call('post', `/users/${ph}/children/${id}`)),
    );
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(await stored(ph)).toHaveLength(10);
  });

  it('con được lưu trữ sau khi gán: PH vẫn thấy, admin vẫn sửa được danh sách', async () => {
    const ph = await user('ph', 'parent');
    const [a, b] = [await user('a', 'student'), await user('b', 'student')];
    const token = await login('ph');
    await call('put', `/users/${ph}/children`, { childIds: [a] }).expect(200);
    await call('post', `/users/${a}/archive`).expect(200);
    const mine = await call(
      'get',
      `/users/parent/${ph}/children`,
      undefined,
      token,
    );
    expect(mine.body[0]).toMatchObject({
      _id: a,
      archivedAt: expect.any(String),
    });
    expect(
      (await call('get', `/grades/student/${a}`, undefined, token)).status,
    ).toBe(200);
    expect(
      links(await call('put', `/users/${ph}/children`, { childIds: [a, b] })),
    ).toHaveLength(2);
  });

  it('tối đa 4 phụ huynh mỗi con, tính cả liên kết theo email, không tính PH đã lưu trữ', async () => {
    const a = await user('a', 'student');
    await user('p1', 'parent', { childEmail: ' A@cl.test ' });
    for (const k of ['p2', 'p3', 'p4'])
      await user(k, 'parent', { childrenIds: [a] });
    const ph = await user('ph', 'parent');
    const res = await call('post', `/users/${ph}/children/${a}`);
    expect([res.status, res.body.code, res.body.childIds]).toEqual([
      409,
      'CHILD_TOO_MANY_PARENTS',
      [a],
    ]);
    await m('User').updateOne(
      { email: 'p4@cl.test' },
      { archivedAt: new Date() },
    );
    await call('post', `/users/${ph}/children/${a}`).expect(200);
  });

  it('không phải phụ huynh => 404; PH đã lưu trữ => 409; vai trò khác => 403', async () => {
    const a = await user('a', 'student');
    const ph = await user('ph', 'parent');
    const token = await login('ph');
    for (const id of [a, 'sai', String(new Types.ObjectId())]) {
      expect(
        (await call('put', `/users/${id}/children`, { childIds: [] })).status,
      ).toBe(404);
      expect((await call('post', `/users/${id}/children/${a}`)).status).toBe(
        404,
      );
      expect((await call('delete', `/users/${id}/children/${a}`)).status).toBe(
        404,
      );
    }
    expect(
      (await call('put', `/users/${ph}/children`, { childIds: [a] }, token))
        .status,
    ).toBe(403);
    expect(
      (await call('post', `/users/${ph}/children/${a}`, undefined, token))
        .status,
    ).toBe(403);
    expect(
      (await call('delete', `/users/${ph}/children/${a}`, undefined, token))
        .status,
    ).toBe(403);
    await call('post', `/users/${ph}/archive`).expect(200);
    const res = await call('post', `/users/${ph}/children/${a}`);
    expect([res.status, res.body.code]).toEqual([409, 'RECORD_ARCHIVED']);
  });
});
