import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ClassEntity } from '../src/classes/schemas/class.schema';
import { AppValidationPipe } from '../src/common/validation';
import { ClassPaymentRequest } from '../src/payment-requests/schemas/class-payment-request.schema';
import { StudentPaymentRequest } from '../src/payment-requests/schemas/student-payment-request.schema';
import { StudentScholarships } from '../src/scholarships/schemas/student-scholarships.schema';
import { addMonths } from '../src/scholarships/scholarship-rules';
import { User } from '../src/users/schemas/user.schema';
import { vnMonthKey } from '../src/utils/vn-time';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

const NOW = vnMonthKey(new Date());
const NEXT = addMonths(NOW, 1);
const LATER = addMonths(NOW, 5);
const [TEACHER_CHILD, POOR] = [
  '5c0000000000000000000001',
  '5c0000000000000000000002',
];

/** FIN-13 bản vá 1: loại, cấu hình, cấp/sửa/gia hạn/dừng, lịch sử, danh sách, hồ sơ tài khoản. */
describe('Học bổng (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<User>;
  let docs: Model<StudentScholarships>;
  const tokens: Record<string, string> = {};
  let seq = 0;

  const call = (
    method: 'get' | 'post' | 'patch',
    path: string,
    body?: object,
    who = 'admin',
  ) => {
    const agent = request(app.getHttpServer());
    return agent[method](path)
      .set('Authorization', `Bearer ${tokens[who]}`)
      .send(body);
  };

  const student = async (extra: Partial<User> = {}): Promise<string> => {
    const n = ++seq;
    const user = await users.create({
      name: `Học sinh ${n}`,
      email: `hs${n}@hb.test`,
      studentCode: `HB${String(n).padStart(4, '0')}`,
      passwordHash: await bcrypt.hash('Test123!', 4),
      role: 'student',
      status: 'active',
      ...extra,
    });
    return String(user._id);
  };
  const legacy = (percent = 50, type = 'teacher_child') =>
    student({
      hasScholarship: true,
      scholarshipPercent: percent,
      scholarshipType: type as User['scholarshipType'],
    });
  const input = (studentId: string, extra: Json = {}): Json => ({
    studentId,
    typeId: TEACHER_CHILD,
    mode: 'percent',
    value: 50,
    fromPeriod: NOW,
    toPeriod: LATER,
    reason: 'Con cô Lan',
    ...extra,
  });
  const grant = async (studentId: string, extra: Json = {}): Promise<Json> =>
    (await call('post', '/scholarships', input(studentId, extra)).expect(201))
      .body.scholarship;
  const get = async (path: string, who = 'admin'): Promise<Json> =>
    (await call('get', path, undefined, who).expect(200)).body;
  const detail = (id: string) => get(`/scholarships/${id}`);
  const actions = async (id: string) =>
    (await detail(id)).history.map((h: Json) => h.action);
  const login = async (email: string) =>
    (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'Test123!' })
        .expect(201)
    ).body as Json;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();
    users = app.get(getModelToken(User.name));
    await users.init(); // chờ tạo xong index, có unique số điện thoại
    docs = app.get(getModelToken(StudentScholarships.name));
    for (const role of ['admin', 'teacher', 'parent'] as const) {
      await student({
        email: `${role}@hb.test`,
        name: role,
        role: role as User['role'],
      });
      tokens[role] = (await login(`${role}@hb.test`)).accessToken;
    }
  }, 60000);

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  describe('loại và cấu hình chung', () => {
    it('chưa lưu gì vẫn có ba loại, trần 40%, vượt trần thì chờ duyệt', async () => {
      const s = await get('/scholarships/settings');
      expect(s).toMatchObject({
        scholarshipCapPercent: 40,
        capExceedPolicy: 'request_exception',
      });
      expect(s.types.map((t: Json) => t.name)).toEqual([
        'Con giáo viên',
        'Hộ nghèo',
        'Con mồ côi',
      ]);
    });

    it('thêm, sửa, ngừng loại; tên trùng không phân biệt hoa thường thì 409', async () => {
      const body = {
        name: ' Học  sinh giỏi ',
        defaultMode: 'amount',
        defaultValue: 300000,
      };
      const type = (await call('post', '/scholarships/types', body).expect(201))
        .body;
      expect(type).toMatchObject({
        name: 'Học sinh giỏi',
        active: true,
        studentCount: 0,
      });
      const dup = await call('post', '/scholarships/types', {
        ...body,
        name: 'HỌC SINH GIỎI',
      }).expect(409);
      expect(dup.body.code).toBe('SCHOLARSHIP_TYPE_DUPLICATE');
      await call('patch', `/scholarships/types/${type._id}`, {
        name: 'học sinh giỏi',
        defaultValue: 400000,
      }).expect(200);

      const hs = await student();
      const s = await grant(hs, {
        typeId: type._id,
        mode: 'amount',
        value: 300000,
      });
      await call('patch', `/scholarships/types/${type._id}`, {
        active: false,
      }).expect(200);
      const refused = await call(
        'post',
        '/scholarships',
        input(await student(), { typeId: type._id }),
      ).expect(409);
      expect(refused.body.code).toBe('SCHOLARSHIP_TYPE_INACTIVE');
      // Học bổng đã cấp vẫn chạy, mức không đổi theo mức mặc định mới, vẫn gia hạn được.
      expect(await detail(s._id)).toMatchObject({
        status: 'active',
        value: 300000,
      });
      await call('patch', `/scholarships/${s._id}`, {
        toPeriod: null,
        reason: 'Gia hạn thêm',
      }).expect(200);
      const { types } = await get('/scholarships/settings');
      expect(types.find((t: Json) => t._id === type._id).studentCount).toBe(1);
    });

    it('giá trị sai thì 400; hai admin cùng lưu thì không mất loại nào', async () => {
      await call('patch', '/scholarships/settings', {
        scholarshipCapPercent: 101,
      }).expect(400);
      const bad = await call('post', '/scholarships/types', {
        name: 'Sai mức',
        defaultMode: 'percent',
        defaultValue: 120,
      }).expect(400);
      expect(bad.body.code).toBe('SCHOLARSHIP_VALUE_INVALID');
      const results = await Promise.all(
        [1, 2, 3, 4].map((n) =>
          call('post', '/scholarships/types', {
            name: `Loại ${n}`,
            defaultMode: 'percent',
            defaultValue: 10,
          }),
        ),
      );
      const created = results.filter((r) => r.status === 201).length;
      expect(created).toBeGreaterThan(0);
      expect(results.every((r) => [201, 409].includes(r.status))).toBe(true);
      const { types } = await get('/scholarships/settings');
      expect(types.filter((t: Json) => /^Loại \d$/.test(t.name))).toHaveLength(
        created,
      );
      const saved = await call('patch', '/scholarships/settings', {
        scholarshipCapPercent: 30,
        capExceedPolicy: 'block',
      }).expect(200);
      expect(saved.body).toMatchObject({
        scholarshipCapPercent: 30,
        capExceedPolicy: 'block',
      });
    });
  });

  describe('cấp, sửa, gia hạn, dừng', () => {
    it('cấp rồi xem lại đúng, có lịch sử và người cấp', async () => {
      const hs = await student();
      const s = await grant(hs);
      expect(s).toMatchObject({
        student: { _id: hs },
        type: { name: 'Con giáo viên' },
        mode: 'percent',
        value: 50,
        fromPeriod: NOW,
        toPeriod: LATER,
        lastPeriod: LATER,
        status: 'active',
        expiringSoon: false,
        legacy: false,
        createdBy: { name: 'admin' },
      });
      const full = await detail(s._id);
      expect(full.history).toEqual([
        expect.objectContaining({
          action: 'grant',
          reason: 'Con cô Lan',
          by: expect.objectContaining({ name: 'admin' }),
        }),
      ]);
    });

    it.each([
      [{ value: 0 }, 'SCHOLARSHIP_VALUE_INVALID'],
      [{ value: 101 }, 'SCHOLARSHIP_VALUE_INVALID'],
      [{ value: 12.5 }, 'SCHOLARSHIP_VALUE_INVALID'],
      [{ mode: 'amount', value: 999 }, 'SCHOLARSHIP_VALUE_INVALID'],
      [{ toPeriod: addMonths(NOW, -1) }, 'SCHOLARSHIP_PERIOD_INVALID'],
      [{ fromPeriod: '2027-13' }, 'VALIDATION_FAILED'],
      [{ reason: '  abc ' }, 'VALIDATION_FAILED'],
      [{ applyToUnpaid: 'yes' }, 'VALIDATION_FAILED'],
    ])('cấp với %j thì 400', async (extra, code) => {
      const hs = await student();
      const res = await call('post', '/scholarships', input(hs, extra)).expect(
        400,
      );
      expect(res.body.code).toBe(code);
      expect(await docs.countDocuments({ _id: hs })).toBe(0);
    });

    it('học sinh không có, không phải học sinh, đã lưu trữ', async () => {
      const teacher = await users.findOne({ role: 'teacher' });
      for (const id of [String(new Types.ObjectId()), String(teacher!._id)]) {
        const res = await call('post', '/scholarships', input(id)).expect(404);
        expect(res.body.code).toBe('STUDENT_NOT_FOUND');
      }
      const archived = await student({ archivedAt: new Date() });
      const res = await call('post', '/scholarships', input(archived)).expect(
        409,
      );
      expect(res.body.code).toBe('RECORD_ARCHIVED');
    });

    it('đang có học bổng: 409 kèm học bổng hiện tại, xác nhận thì cái cũ dừng từ kỳ của cái mới', async () => {
      const hs = await student();
      const old = await grant(hs);
      const next = input(hs, {
        typeId: POOR,
        value: 70,
        fromPeriod: NEXT,
        toPeriod: null,
      });
      const res = await call('post', '/scholarships', next).expect(409);
      expect(res.body).toMatchObject({
        code: 'SCHOLARSHIP_EXISTS',
        current: { _id: old._id, type: { name: 'Con giáo viên' } },
      });
      const fresh = await grant(hs, { ...next, replaceId: old._id });
      expect(fresh.status).toBe('upcoming');
      const was = await detail(old._id);
      // Kỳ này cái cũ vẫn áp dụng.
      expect(was).toMatchObject({
        status: 'active',
        lastPeriod: NOW,
        expiringSoon: true,
      });
      expect(was.history.map((h: Json) => h.action)).toEqual([
        'grant',
        'replace',
      ]);
      const both = await get(`/scholarships/student/${hs}`);
      expect(both.current._id).toBe(old._id);
      expect(both.items.map((i: Json) => i._id)).toEqual([fresh._id, old._id]);
    });

    it('hai kỳ hạn không trùng nhau thì cấp được, sửa cho trùng thì 409', async () => {
      const hs = await student();
      const a = await grant(hs, { toPeriod: NEXT });
      await grant(hs, { fromPeriod: addMonths(NOW, 3), toPeriod: null });
      const res = await call('patch', `/scholarships/${a._id}`, {
        toPeriod: LATER,
        reason: 'Gia hạn thêm',
      }).expect(409);
      expect(res.body.code).toBe('SCHOLARSHIP_PERIOD_OVERLAP');
      await call('patch', `/scholarships/${a._id}`, {
        toPeriod: addMonths(NOW, 2),
        reason: 'Gia hạn thêm',
      }).expect(200);
    });

    it('sửa và gia hạn ghi lịch sử từng trường; gửi lại y nguyên không ghi gì', async () => {
      const s = await grant(await student());
      await call('patch', `/scholarships/${s._id}`, {
        toPeriod: null,
        reason: 'Gia hạn thêm',
      }).expect(200);
      await call('patch', `/scholarships/${s._id}`, {
        mode: 'amount',
        reason: 'Đổi sang tiền',
      }).expect(400);
      await call('patch', `/scholarships/${s._id}`, {
        typeId: POOR,
        mode: 'amount',
        value: 200000,
        reason: 'Đổi sang tiền',
      }).expect(200);
      await call('patch', `/scholarships/${s._id}`, {
        mode: 'amount',
        value: 200000,
        reason: 'Bấm lưu lần nữa',
      }).expect(200);
      const { history, reason } = await detail(s._id);
      expect(reason).toBe('Con cô Lan');
      expect(history.map((h: Json) => [h.action, h.changes])).toEqual([
        ['grant', []],
        ['extend', [{ field: 'toPeriod', from: LATER, to: null }]],
        [
          'update',
          [
            { field: 'type', from: 'Con giáo viên', to: 'Hộ nghèo' },
            { field: 'mode', from: 'percent', to: 'amount' },
            { field: 'value', from: 50, to: 200000 },
          ],
        ],
      ]);
    });

    it('dừng từ kỳ này, không sửa hay dừng lại được, cấp mới được', async () => {
      const hs = await student();
      const s = await grant(hs, { fromPeriod: addMonths(NOW, -2) });
      await call('post', `/scholarships/${s._id}/stop`, {
        reason: 'abc',
      }).expect(400);
      const res = await call('post', `/scholarships/${s._id}/stop`, {
        reason: 'Hết điều kiện',
      }).expect(200);
      expect(res.body.scholarship).toMatchObject({
        status: 'stopped',
        lastPeriod: addMonths(NOW, -1),
        stopReason: 'Hết điều kiện',
      });
      for (const again of [
        call('post', `/scholarships/${s._id}/stop`, { reason: 'Dừng lần nữa' }),
        call('patch', `/scholarships/${s._id}`, {
          value: 10,
          reason: 'Sửa lại mức',
        }),
      ]) {
        expect((await again.expect(409)).body.code).toBe('SCHOLARSHIP_STOPPED');
      }
      await grant(hs);
    });

    it('nhiều admin cấp cùng lúc: đúng một học bổng có hiệu lực', async () => {
      const hs = await student();
      const results = await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          call('post', '/scholarships', input(hs, { value: 10 + i })),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([
        201, 409, 409, 409, 409, 409,
      ]);
      expect((await get(`/scholarships/student/${hs}`)).items).toHaveLength(1);

      // Cùng xác nhận thay một học bổng: cũng chỉ một người được.
      const { current } = await get(`/scholarships/student/${hs}`);
      const again = await Promise.all(
        [20, 30].map((value) =>
          call(
            'post',
            '/scholarships',
            input(hs, { value, replaceId: current._id }),
          ),
        ),
      );
      expect(again.map((r) => r.status).sort()).toEqual([201, 409]);
      const { items } = await get(`/scholarships/student/${hs}`);
      expect(items.filter((i: Json) => i.status === 'active')).toHaveLength(1);
    });
  });

  describe('học bổng kiểu cũ trên hồ sơ', () => {
    it('hiện như học bổng thường, lần sửa đầu chuyển sang bản ghi và giữ _id', async () => {
      const hs = await legacy(70, 'poor_family');
      const { current } = await get(`/scholarships/student/${hs}`);
      expect(current).toMatchObject({
        _id: hs,
        legacy: true,
        type: { name: 'Hộ nghèo' },
        value: 70,
        fromPeriod: null,
        status: 'active',
      });
      await call('patch', `/scholarships/${hs}`, {
        value: 60,
        reason: 'Giảm mức hỗ trợ',
      }).expect(200);
      expect(await detail(hs)).toMatchObject({
        _id: hs,
        legacy: false,
        value: 60,
      });
      expect(await actions(hs)).toEqual(['convert', 'update']);
    });

    it('cấp mới cũng phải xác nhận thay học bổng cũ', async () => {
      const hs = await legacy();
      const res = await call('post', '/scholarships', input(hs)).expect(409);
      expect(res.body.current).toMatchObject({ _id: hs, legacy: true });
      await grant(hs, { replaceId: hs });
      const { items } = await get(`/scholarships/student/${hs}`);
      expect(items.map((i: Json) => i.status)).toEqual(['active', 'stopped']);
    });
  });

  describe('danh sách', () => {
    const names = (page: Json) => page.items.map((i: Json) => i.student.name);

    it('lọc theo tên, loại, trạng thái; sắp xếp, chia trang; kèm lớp đang học', async () => {
      const make = async (name: string, extra: Json) =>
        grant(await student({ name }), extra);
      const a = await make('Đặng Lọc An', { toPeriod: NEXT });
      await make('Ngô Lọc Bình', { typeId: POOR, toPeriod: null });
      await make('Bùi Lọc Chi', { fromPeriod: NEXT });
      const d = await make('Vũ Lọc Dũng', {});
      await call('post', `/scholarships/${d._id}/stop`, {
        reason: 'Hết điều kiện',
      });
      await student({
        name: 'Lê Lọc Em',
        hasScholarship: true,
        scholarshipPercent: 30,
      });
      await app
        .get<Model<ClassEntity>>(getModelToken(ClassEntity.name))
        .create({
          name: 'Toán 9A',
          subject: 'Toán',
          teacherId: new Types.ObjectId(),
          studentIds: [new Types.ObjectId(a.student._id)],
          status: 'active',
        });
      const list = (params: string) =>
        get(`/scholarships?page=1&q=loc&sort=studentName${params}`);

      const all = await list('');
      expect(names(all)).toEqual([
        'Bùi Lọc Chi',
        'Đặng Lọc An',
        'Lê Lọc Em',
        'Ngô Lọc Bình',
        'Vũ Lọc Dũng',
      ]);
      expect(all.items[1].classes).toEqual(['Toán 9A']);
      expect(names(await list('&status=active'))).toHaveLength(3);
      expect(names(await list('&status=expiring'))).toEqual(['Đặng Lọc An']);
      expect(names(await list('&status=upcoming'))).toEqual(['Bùi Lọc Chi']);
      expect(names(await list('&status=ended'))).toEqual(['Vũ Lọc Dũng']);
      expect(names(await list(`&typeId=${POOR}`))).toEqual(['Ngô Lọc Bình']);
      const page2 = await get(
        '/scholarships?page=2&limit=2&q=loc&sort=studentName',
      );
      expect(page2).toMatchObject({ total: 5, page: 2, limit: 2 });
      expect(names(page2)).toEqual(['Lê Lọc Em', 'Ngô Lọc Bình']);
      await call('get', '/scholarships').expect(400);
    });

    it('tổng: chỉ tính khoản chưa huỷ của khoản thu đang hiệu lực kỳ này', async () => {
      const classReqs = app.get<Model<ClassPaymentRequest>>(
        getModelToken(ClassPaymentRequest.name),
      );
      const studentReqs = app.get<Model<StudentPaymentRequest>>(
        getModelToken(StudentPaymentRequest.name),
      );
      const make = async (
        status: string,
        periodKey: string,
        discounts: Array<[number, string]>,
      ) => {
        const classId = new Types.ObjectId();
        const common = { classId, className: 'Lớp', title: 'Học phí' };
        const { _id } = await classReqs.create({
          ...common,
          amount: 1000000,
          createdBy: new Types.ObjectId(),
          status: status as ClassPaymentRequest['status'],
          periodKey,
        });
        await studentReqs.create(
          discounts.map(([discountAmount, s]) => ({
            ...common,
            classPaymentRequestId: _id,
            studentId: new Types.ObjectId(),
            studentName: 'HS',
            baseAmount: 1000000,
            discountAmount,
            finalAmount: 1000000 - discountAmount,
            status: s as StudentPaymentRequest['status'],
          })),
        );
      };
      await make('active', NOW, [
        [100000, 'pending'],
        [200000, 'paid'],
        [400000, 'cancelled'],
      ]);
      await make('pending_exception', NOW, [[800000, 'pending']]);
      await make('active', NEXT, [[900000, 'pending']]);
      const summary = await get('/scholarships/summary');
      expect(summary).toMatchObject({ period: NOW, discountTotal: 300000 });
      const active = await get('/scholarships?page=1&status=active');
      const expiring = await get('/scholarships?page=1&status=expiring');
      expect([summary.activeCount, summary.expiringCount]).toEqual([
        active.total,
        expiring.total,
      ]);
    });
  });

  describe('quyền xem', () => {
    it('chỉ admin gọi được', async () => {
      const hs = await student();
      const email = (await users.findById(hs))!.email;
      tokens.hs = (await login(email)).accessToken;
      for (const who of ['teacher', 'parent', 'hs']) {
        await call('get', '/scholarships?page=1', undefined, who).expect(403);
        await call('get', '/scholarships/settings', undefined, who).expect(403);
        await call('get', `/scholarships/student/${hs}`, undefined, who).expect(
          403,
        );
        await call('post', '/scholarships', input(hs), who).expect(403);
      }
    });

    it('học sinh thấy phần trăm nhưng không thấy loại, ở mọi API trả hồ sơ của mình', async () => {
      const cases = [await legacy(45), await student()];
      await grant(cases[1], { value: 45 });
      for (const hs of cases) {
        const session = await login((await users.findById(hs))!.email);
        tokens.hs = session.accessToken;
        const refreshed = await request(app.getHttpServer())
          .post('/auth/refresh')
          .send({ refreshToken: session.refreshToken })
          .expect(201);
        const profile = await call(
          'patch',
          '/users/me/profile',
          { name: 'Tên mới' },
          'hs',
        ).expect(200);
        for (const me of [
          session.user,
          refreshed.body.user,
          await get(`/users/${hs}`, 'hs'),
          profile.body,
        ]) {
          expect(me).toMatchObject({
            hasScholarship: true,
            scholarshipPercent: 45,
          });
          expect(me).not.toHaveProperty('scholarshipType');
          expect(JSON.stringify(me)).not.toMatch(/Con cô Lan|teacher_child/);
        }
      }
    });

    it('giáo viên, phụ huynh không có trường nào về học bổng', async () => {
      for (const who of ['teacher', 'parent']) {
        const { user } = await login(`${who}@hb.test`);
        const self = await get(`/users/${user._id}`, who);
        for (const me of [user, self]) {
          expect(Object.keys(me).filter((k) => /scholarship/i.test(k))).toEqual(
            [],
          );
        }
      }
    });
  });

  describe('form tài khoản cũ', () => {
    let customType: string;
    beforeAll(async () => {
      customType = (
        await call('post', '/scholarships/types', {
          name: 'Tự đặt',
          defaultMode: 'percent',
          defaultValue: 30,
        }).expect(201)
      ).body._id;
    });

    /** Đúng những gì admin-dashboard.tsx gửi: luôn kèm học bổng, lấy từ API user. */
    const oldForm = async (id: string, edit: Json = {}) => {
      const user = await get(`/users/${id}`);
      const form = {
        hasScholarship: user.hasScholarship || false,
        scholarshipType: user.scholarshipType || '',
        scholarshipPercent: user.scholarshipPercent || 0,
        ...edit,
      };
      return call('patch', `/users/${id}`, {
        phone: `09${String(++seq).padStart(8, '0')}`,
        hasScholarship: form.hasScholarship,
        scholarshipType: form.hasScholarship
          ? form.scholarshipType || undefined
          : undefined,
        scholarshipPercent: form.hasScholarship ? form.scholarshipPercent : 0,
      }).expect(200);
    };

    it.each([
      [
        'phần trăm, loại cũ',
        () => ({}),
        { scholarshipType: 'teacher_child', scholarshipPercent: 50 },
      ],
      [
        'phần trăm, loại tự đặt',
        () => ({ typeId: customType, value: 30 }),
        { scholarshipPercent: 30 },
      ],
      [
        'số tiền',
        () => ({ typeId: customType, mode: 'amount', value: 300000 }),
        { scholarshipPercent: 0 },
      ],
      [
        'số tiền, loại cũ',
        () => ({ mode: 'amount', value: 300000 }),
        { scholarshipType: 'teacher_child', scholarshipPercent: 0 },
      ],
      [
        'chưa tới kỳ',
        () => ({ fromPeriod: NEXT }),
        { scholarshipType: 'teacher_child', scholarshipPercent: 50 },
      ],
    ])(
      'chỉ sửa số điện thoại, học bổng %s: giữ nguyên',
      async (_name, extra, shown) => {
        const hs = await student();
        const s = await grant(hs, extra());
        const before = await docs.findById(hs).lean();
        const res = await oldForm(hs);
        expect(res.body).toMatchObject({ hasScholarship: true, ...shown });
        expect('scholarshipType' in res.body).toBe('scholarshipType' in shown);
        expect(res.body.phone).toBeDefined();
        expect(await docs.findById(hs).lean()).toEqual(before);
        expect(await actions(s._id)).toEqual(['grant']);
      },
    );

    it('không có học bổng, học bổng đã hết, học bổng còn trên hồ sơ: cũng không đổi gì', async () => {
      const none = await student();
      const ended = await student();
      const s = await grant(ended);
      await call('post', `/scholarships/${s._id}/stop`, {
        reason: 'Hết điều kiện',
      }).expect(200);
      const old = await legacy(70, 'poor_family');
      for (const [id, expected] of [
        [none, { hasScholarship: false }],
        [ended, { hasScholarship: false }],
        [
          old,
          {
            hasScholarship: true,
            scholarshipPercent: 70,
            scholarshipType: 'poor_family',
          },
        ],
      ] as const) {
        const before = await docs.findById(id).lean();
        expect((await oldForm(id)).body).toMatchObject(expected);
        expect(await docs.findById(id).lean()).toEqual(before);
      }
    });

    it('sửa thật trong form thì đổi học bổng và ghi lịch sử', async () => {
      const hs = await student();
      const s = await grant(hs);
      expect(
        (await oldForm(hs, { scholarshipPercent: 80 })).body.scholarshipPercent,
      ).toBe(80);
      expect(
        (await oldForm(hs, { scholarshipType: 'orphan' })).body.scholarshipType,
      ).toBe('orphan');
      expect(await detail(s._id)).toMatchObject({
        value: 80,
        type: { name: 'Con mồ côi' },
        toPeriod: LATER,
      });
      expect(
        (await oldForm(hs, { hasScholarship: false })).body.hasScholarship,
      ).toBe(false);
      expect(await actions(s._id)).toEqual([
        'grant',
        'update',
        'update',
        'stop',
      ]);
      const on = await oldForm(hs, {
        hasScholarship: true,
        scholarshipPercent: 25,
        scholarshipType: 'orphan',
      });
      expect(on.body).toMatchObject({
        hasScholarship: true,
        scholarshipPercent: 25,
      });
      expect((await get(`/scholarships/student/${hs}`)).current).toMatchObject({
        value: 25,
        fromPeriod: NOW,
      });
    });

    it('đã có học bổng khác nối tiếp từ tháng sau: sửa số điện thoại giữ nguyên cả hai', async () => {
      const hs = await student();
      const s = await grant(hs);
      await grant(hs, {
        typeId: POOR,
        value: 70,
        fromPeriod: NEXT,
        toPeriod: null,
        replaceId: s._id,
      });
      const before = await docs.findById(hs).lean();
      expect((await oldForm(hs)).body).toMatchObject({
        scholarshipType: 'teacher_child',
        scholarshipPercent: 50,
      });
      expect(await docs.findById(hs).lean()).toEqual(before);
    });

    it('trùng số điện thoại thì học bổng cũng không đổi', async () => {
      await student({ phone: '0999999999' });
      const hs = await student();
      const s = await grant(hs);
      await call('patch', `/users/${hs}`, {
        phone: '0999999999',
        hasScholarship: false,
      }).expect(409);
      expect(await actions(s._id)).toEqual(['grant']);
    });

    it('bộ lọc tài khoản đúng với cả học bổng cũ và mới', async () => {
      const name = 'Bộ lọc';
      const old = await student({
        name,
        hasScholarship: true,
        scholarshipPercent: 50,
        scholarshipType: 'poor_family' as User['scholarshipType'],
      });
      const fresh = await student({ name });
      await grant(fresh, { typeId: POOR });
      const custom = await student({ name });
      await grant(custom, {
        typeId: customType,
        mode: 'amount',
        value: 300000,
      });
      const soon = await student({ name });
      await grant(soon, { fromPeriod: NEXT });
      // Hồ sơ còn ghi có học bổng nhưng học bổng đã dừng.
      const stopped = await student({
        name,
        hasScholarship: true,
        scholarshipPercent: 50,
        scholarshipType: 'poor_family' as User['scholarshipType'],
      });
      await call('post', `/scholarships/${stopped}/stop`, {
        reason: 'Hết điều kiện',
      }).expect(200);
      const none = await student({ name });
      const found = async (params: string) => {
        const page = await get(
          `/users?page=1&role=student&q=${encodeURIComponent('bo loc')}${params}`,
        );
        return page.items.map((u: Json) => u._id).sort();
      };
      expect(await found('&hasScholarship=true')).toEqual(
        [old, fresh, custom, soon].sort(),
      );
      expect(await found('&hasScholarship=false')).toEqual(
        [stopped, none].sort(),
      );
      expect(await found('&scholarshipType=poor_family')).toEqual(
        [old, fresh].sort(),
      );
      expect(
        await found('&hasScholarship=true&scholarshipType=teacher_child'),
      ).toEqual([soon]);
      // Theo id loại: cả loại tự đặt lẫn học bổng kiểu cũ chưa chuyển.
      expect(await found(`&scholarshipTypeId=${POOR}`)).toEqual(
        [old, fresh].sort(),
      );
      expect(await found(`&scholarshipTypeId=${customType}`)).toEqual([custom]);
      expect(await found(`&scholarshipTypeId=${TEACHER_CHILD}`)).toEqual([
        soon,
      ]);
      expect(
        await found(`&scholarshipTypeId=${POOR}&hasScholarship=false`),
      ).toEqual([]);
      expect(await found(`&scholarshipTypeId=${'f'.repeat(24)}`)).toEqual([]);
      const listed = (await get('/users?role=student')) as unknown as Json[];
      expect(listed.find((u) => u._id === stopped)?.hasScholarship).toBe(false);
      expect(listed.find((u) => u._id === fresh)).toMatchObject({
        hasScholarship: true,
        scholarshipType: 'poor_family',
      });
    });

    it('lọc theo id loại: bỏ học bổng hết hạn, hồ sơ 0%; chia trang đúng; chỉ admin', async () => {
      const name = 'Lọc loại';
      const tag = encodeURIComponent('loc loai');
      const url = `/users?page=1&q=${tag}&scholarshipTypeId=${customType}`;
      const expired = await student({ name });
      await grant(expired, {
        typeId: customType,
        fromPeriod: addMonths(NOW, -3),
        toPeriod: addMonths(NOW, -1),
      });
      await student({
        name,
        hasScholarship: true,
        scholarshipPercent: 0,
        scholarshipType: 'poor_family' as User['scholarshipType'],
      });
      expect((await get(url)).total).toBe(0);
      expect(
        (await get(`/users?page=1&q=${tag}&scholarshipTypeId=${POOR}`)).total,
      ).toBe(0);

      const granted = [await student({ name }), await student({ name })];
      for (const id of granted) await grant(id, { typeId: customType });
      const pages = [
        await get(`${url}&limit=1`),
        await get(`${url.replace('page=1', 'page=2')}&limit=1`),
      ];
      expect(pages.map((p) => p.total)).toEqual([2, 2]);
      expect(
        pages.flatMap((p) => p.items.map((u: Json) => u._id)).sort(),
      ).toEqual(granted.sort());
      await call('get', '/users?page=1&scholarshipTypeId=x').expect(400);
      for (const who of ['teacher', 'parent']) {
        await call('get', url, undefined, who).expect(403);
      }
    });
  });
});
