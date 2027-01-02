import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Attendance } from '../src/attendance/schemas/attendance.schema';
import { ClassesService } from '../src/classes/classes.service';
import { ClassEntity } from '../src/classes/schemas/class.schema';
import { EnrollmentHistory } from '../src/classes/schemas/enrollment-history.schema';
import { AppValidationPipe } from '../src/common/validation';
import { Grade } from '../src/grades/schemas/grade.schema';
import { StudentPaymentRequest } from '../src/payment-requests/schemas/student-payment-request.schema';
import { PayosGateway } from '../src/payments/gateways/payos.gateway';
import { Payment } from '../src/payments/schemas/payment.schema';
import { Session } from '../src/sessions/schemas/session.schema';
import { User } from '../src/users/schemas/user.schema';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
type Method = 'get' | 'post' | 'patch' | 'delete';

const FEE = 1_500_000;
const TUE_THU = [2, 4].map((dayOfWeek) => ({
  dayOfWeek,
  startTime: '18:00',
  endTime: '19:30',
}));
const oid = (id: string) => new Types.ObjectId(id);
const vn = (day: string, time = '10:00') => new Date(`${day}T${time}:00+07:00`);

/** ACC-06. Hôm nay là thứ 4, 13/01/2027, 10:00 giờ VN, như bản nháp. */
describe('Bảo lưu, nghỉ học, lịch sử lớp (e2e)', () => {
  const NOW = vn('2027-01-13');
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<User>;
  let classes: Model<ClassEntity>;
  let charges: Model<StudentPaymentRequest>;
  let payments: Model<Payment>;
  let history: Model<EnrollmentHistory>;
  let sessions: Model<Session>;
  let attendance: Model<Attendance>;
  let grades: Model<Grade>;
  let passwordHash: string;
  let adminId: string;
  const tokens: Record<string, string> = {};
  let seq = 0;

  const call = (method: Method, path: string, body?: object, who = 'admin') => {
    const api = request(app.getHttpServer());
    return api[method](path)
      .set('Authorization', `Bearer ${tokens[who]}`)
      .send(body);
  };
  const get = async (path: string, who = 'admin') =>
    (await call('get', path, undefined, who).expect(200)).body;
  const login = async (id: string) => {
    const { email } = (await users.findById(id).lean())!;
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: 'Test123!' })
      .expect(201);
    tokens[id] = res.body.accessToken;
  };
  const person = async (extra: Json = {}): Promise<string> => {
    const n = ++seq;
    const user = await users.create({
      name: `Em ${n}`,
      email: `u${n}@acc06.test`,
      passwordHash,
      role: 'student',
      status: 'active',
      ...extra,
    });
    return String(user._id);
  };
  const makeClass = async (
    studentId: string,
    extra: Json = {},
    joinedAt = '2026-10-01',
  ) =>
    String(
      (
        await classes.create({
          name: `Lớp ${++seq}`,
          subject: 'Toán',
          fee: FEE,
          status: 'active',
          startDate: new Date('2026-10-01'),
          schedule: TUE_THU,
          studentIds: [oid(studentId)],
          enrollments: [
            {
              studentId: oid(studentId),
              enrolledAt: vn(joinedAt),
              enrolledAtSource: 'exact',
            },
          ],
          ...extra,
        } as Partial<ClassEntity>)
      )._id,
    );
  const bill = (classId: string, periodKey: string) =>
    call('post', '/payment-requests/class', {
      classId,
      title: `Học phí ${periodKey}`,
      periodKey,
      dueDate: `${periodKey}-10`,
    }).expect(201);
  const chargeIn = async (classId: string, title: string) =>
    (await charges.findOne({ classId: oid(classId), title }).lean())!;
  const members = async (classId: string) =>
    (await classes.findById(classId).lean())!.studentIds.map(String);
  const change = (sid: string, body: Json) =>
    call('patch', `/users/${sid}/learning-status`, {
      effectiveAt: '2027-01-13',
      ...body,
    });
  const pause = (sid: string, body: Json = {}) =>
    change(sid, {
      status: 'paused',
      reason: 'schedule',
      expectedReturnAt: '2027-03-01',
      ...body,
    });
  const timeline = async (sid: string, who = 'admin') =>
    (await get(`/users/${sid}/learning-history`, who)).items as Json[];

  /** Hai lớp, mỗi lớp có khoản tháng 1 và tháng 2. */
  const twoClasses = async () => {
    const hs = await person();
    const a = await makeClass(hs);
    const b = await makeClass(hs, {
      schedule: [{ dayOfWeek: 6, startTime: '08:00', endTime: '09:30' }],
    });
    for (const id of [a, b]) {
      await bill(id, '2027-01');
      await bill(id, '2027-02');
    }
    return { hs, a, b };
  };

  beforeAll(async () => {
    jest.useFakeTimers({
      now: NOW,
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    jest
      .spyOn(PayosGateway.prototype, 'cancelPaymentLink')
      .mockImplementation(async () => undefined);
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();
    users = app.get(getModelToken(User.name));
    classes = app.get(getModelToken(ClassEntity.name));
    charges = app.get(getModelToken(StudentPaymentRequest.name));
    payments = app.get(getModelToken(Payment.name));
    history = app.get(getModelToken(EnrollmentHistory.name));
    sessions = app.get(getModelToken(Session.name));
    attendance = app.get(getModelToken(Attendance.name));
    grades = app.get(getModelToken(Grade.name));
    await users.init();
    passwordHash = await bcrypt.hash('Test123!', 4);
    adminId = await person({ role: 'admin' });
    await login(adminId);
    tokens.admin = tokens[adminId];
  }, 60000);

  beforeEach(() => {
    jest.setSystemTime(NOW);
  });
  const after = (minutes: number) =>
    jest.setSystemTime(new Date(+NOW + minutes * 60_000));

  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
    await mongo?.stop();
    jest.useRealTimers();
  });

  describe('đổi trạng thái', () => {
    it('bảo lưu: xem trước theo lớp, rời mọi lớp đang học, xử lý học phí như khi rời lớp, vẫn đăng nhập được', async () => {
      const { hs, a, b } = await twoClasses();
      const ended = await makeClass(hs, { status: 'completed' });
      const jan = await chargeIn(a, 'Học phí 2027-01');
      const seen = await get(`/users/${hs}/leave-preview?leftAt=2027-01-13`);
      expect(seen.blocked).toBe(false);
      expect(seen.remainingTotal).toBe(2 * FEE);
      expect(
        seen.classes.map((c: Json) => [c.classId, c.unpaid.length]),
      ).toEqual([
        [a, 2],
        [b, 2],
      ]);
      expect(seen.classes[0].unpaid[0].amounts.by_sessions).toBe(562_000);

      const { body } = await pause(hs, {
        charges: [
          {
            studentPaymentRequestId: String(jan._id),
            action: 'by_sessions',
            expectedAmount: FEE,
          },
        ],
      }).expect(200);
      expect(body).toMatchObject({
        learningStatus: 'paused',
        learningStatusAt: NOW.toISOString(),
        expectedReturnAt: '2027-03-01T00:00:00.000Z',
        changedCharges: 3,
        cancelledPayments: 0,
        remainingTotal: FEE + 562_000,
      });
      expect(body.leftClasses.map((c: Json) => c.classId)).toEqual([a, b]);
      expect([await members(a), await members(b)]).toEqual([[], []]);
      expect(await members(ended)).toEqual([hs]);
      expect((await chargeIn(a, 'Học phí 2027-01')).finalAmount).toBe(562_000);
      for (const id of [a, b]) {
        expect((await chargeIn(id, 'Học phí 2027-02')).status).toBe(
          'cancelled',
        );
      }
      expect((await users.findById(hs).lean())!.status).toBe('active');
      await login(hs);
      expect(await get(`/users/${hs}/leave-preview`)).toEqual({
        blocked: false,
        classes: [],
        remainingTotal: 0,
      });
    });

    it('một lớp có tiền mặt đang chờ hoặc lựa chọn sai: không lớp nào bị đổi', async () => {
      const { hs, a, b } = await twoClasses();
      const jan = await chargeIn(b, 'Học phí 2027-01');
      const feb = await chargeIn(b, 'Học phí 2027-02');
      const cash = await payments.create({
        requestIds: [jan._id],
        paidBy: oid(hs),
        studentId: oid(hs),
        amount: FEE,
        method: 'CASH',
        status: 'pending_cash',
      } as unknown as Partial<Payment>);
      expect((await get(`/users/${hs}/leave-preview`)).blocked).toBe(true);
      const tries: Array<[Json, number, string]> = [
        [{}, 409, 'CHARGE_CASH_PENDING'],
      ];
      const pick = (id: unknown, action: string, extra: Json = {}) => ({
        charges: [{ studentPaymentRequestId: String(id), action, ...extra }],
      });
      const check = async () => {
        for (const [body, status, code] of tries) {
          const res = await pause(hs, body);
          expect([body, res.status, res.body.code]).toEqual([
            body,
            status,
            code,
          ]);
        }
        expect([await members(a), await members(b)]).toEqual([[hs], [hs]]);
        expect(await history.countDocuments({ studentId: oid(hs) })).toBe(0);
        expect(
          await charges.countDocuments({
            studentId: oid(hs),
            status: 'pending',
          }),
        ).toBe(4);
        expect((await get(`/users/${hs}`)).learningStatus).toBe('active');
      };
      await check();
      await payments.deleteOne({ _id: cash._id });
      const stranger = await twoClasses();
      const notMine = await chargeIn(stranger.a, 'Học phí 2027-01');
      tries.splice(
        0,
        1,
        [pick(feb._id, 'keep'), 400, 'CHARGE_ACTION_INVALID'],
        [pick(jan._id, 'keep', { expectedAmount: 1 }), 409, 'CHARGE_CHANGED'],
        [pick(notMine._id, 'cancel'), 409, 'CHARGE_CHANGED'],
        [pick(new Types.ObjectId(), 'cancel'), 409, 'CHARGE_CHANGED'],
        [{ effectiveAt: '2026-09-01' }, 400, 'LEAVE_DATE_INVALID'],
        [{ effectiveAt: '2027-01-14' }, 400, 'LEAVE_DATE_INVALID'],
        [{ effectiveAt: '2027-02-30' }, 400, 'LEAVE_DATE_INVALID'],
        [{ expectedReturnAt: '2027-01-13' }, 400, 'LEAVE_DATE_INVALID'],
        [{ expectedReturnAt: undefined }, 400, 'VALIDATION_FAILED'],
        [{ reason: undefined }, 400, 'VALIDATION_FAILED'],
        [{ status: 'left', reason: undefined }, 400, 'VALIDATION_FAILED'],
        [{ reason: 'other' }, 400, 'VALIDATION_FAILED'],
        [{ status: 'nghi' }, 400, 'VALIDATION_FAILED'],
        [{ effectiveAt: undefined }, 400, 'VALIDATION_FAILED'],
      );
      await check();
      const teacher = await person({ role: 'teacher' });
      for (const id of [teacher, String(new Types.ObjectId()), 'sai']) {
        await pause(id).expect(404);
        await call('get', `/users/${id}/leave-preview`).expect(404);
      }
    });

    it('dừng sau khi rời lớp thứ nhất: gọi lại y nguyên thì làm nốt, không rời hay đổi học phí hai lần', async () => {
      const { hs, a, b } = await twoClasses();
      const body = {
        charges: await Promise.all(
          [a, b].map(async (id) => ({
            studentPaymentRequestId: String(
              (await chargeIn(id, 'Học phí 2027-01'))._id,
            ),
            action: 'by_sessions',
            expectedAmount: FEE,
          })),
        ),
      };
      const service = app.get(ClassesService) as unknown as {
        pullStudent: (...args: unknown[]) => Promise<unknown>;
      };
      const real = service.pullStudent.bind(service);
      const spy = jest
        .spyOn(service, 'pullStudent')
        .mockImplementationOnce((...args) => real(...args))
        .mockRejectedValueOnce(new Error('mất kết nối'));
      await pause(hs, body).expect(500);
      spy.mockRestore();
      expect([await members(a), await members(b)]).toEqual([[], [hs]]);
      expect((await get(`/users/${hs}`)).learningStatus).toBe('active');
      const first = await chargeIn(a, 'Học phí 2027-01');

      const again = await pause(hs, body).expect(200);
      expect(again.body.leftClasses.map((c: Json) => c.classId)).toEqual([b]);
      expect(await chargeIn(a, 'Học phí 2027-01')).toEqual(first);
      // Thứ 7: đã học 02 và 09 trên 5 buổi.
      expect((await chargeIn(b, 'Học phí 2027-01')).finalAmount).toBe(600_000);
      expect(
        await history.countDocuments({ studentId: oid(hs), done: true }),
      ).toBe(2);

      const third = await pause(hs, body).expect(200);
      expect(third.body).toMatchObject({ leftClasses: [], changedCharges: 0 });
      expect(
        (await timeline(hs)).filter((i) => i.type === 'status'),
      ).toHaveLength(1);
    });

    it('bấm hai lần song song: rời mỗi lớp một lần, một dòng trạng thái', async () => {
      const { hs, a, b } = await twoClasses();
      const results = await Promise.all([pause(hs), pause(hs), pause(hs)]);
      expect(results.some((r) => r.status === 200)).toBe(true);
      expect(results.every((r) => r.status === 200 || r.status === 409)).toBe(
        true,
      );
      await pause(hs).expect(200);
      expect([await members(a), await members(b)]).toEqual([[], []]);
      expect(await history.countDocuments({ studentId: oid(hs) })).toBe(2);
      for (const id of [a, b]) {
        const feb = await charges
          .findOne({ classId: oid(id), title: 'Học phí 2027-02' })
          .select('+adjustments')
          .lean();
        expect(feb!.adjustments).toHaveLength(1);
      }
      expect(
        (await timeline(hs)).filter((i) => i.type === 'status'),
      ).toHaveLength(1);
    });

    it('em không có lớp nào, bấm nhiều lần cùng lúc: một dòng trạng thái', async () => {
      const hs = await person();
      const results = await Promise.all(
        Array.from({ length: 6 }, () => pause(hs)),
      );
      expect(results.map((r) => r.status)).toEqual(Array(6).fill(200));
      expect(await timeline(hs)).toHaveLength(1);
    });

    it('đổi ngày học lại, nghỉ hẳn, tốt nghiệp, học lại', async () => {
      const hs = await person();
      await pause(hs).expect(200);
      const later = await pause(hs, { expectedReturnAt: '2027-04-01' }).expect(
        200,
      );
      expect(later.body.expectedReturnAt).toBe('2027-04-01T00:00:00.000Z');
      const left = await change(hs, { status: 'left', reason: 'fee' }).expect(
        200,
      );
      expect(left.body).toMatchObject({
        learningStatus: 'left',
        expectedReturnAt: null,
      });
      await change(hs, { status: 'graduated' }).expect(200);
      const back = await change(hs, { status: 'active' }).expect(200);
      expect(back.body).toMatchObject({
        learningStatus: 'active',
        leftClasses: [],
      });
      await change(hs, { status: 'active' }).expect(200);
      expect((await timeline(hs)).map((i) => i.status)).toEqual([
        'active',
        'graduated',
        'left',
        'paused',
        'paused',
      ]);
      const c = await makeClass(hs);
      await change(hs, { status: 'graduated' }).expect(200);
      expect(await members(c)).toEqual([]);
      expect(await history.findOne({ classId: oid(c) }).lean()).toMatchObject({
        reason: 'other',
        note: 'Hoàn thành khoá học',
      });
    });

    it('thêm em không còn học vào lớp bằng đường nào cũng về đang học', async () => {
      const host = await makeClass(await person(), { schedule: [] });
      const ways: Array<(hs: string) => Promise<unknown>> = [
        (hs) =>
          call('post', `/classes/${host}/students`, { studentId: hs }).expect(
            201,
          ),
        (hs) =>
          call('post', `/classes/${host}/students/bulk`, {
            studentIds: [hs],
          }).expect(201),
        async (hs) =>
          call('patch', `/classes/${host}`, {
            studentIds: [...(await members(host)), hs],
          }).expect(200),
        (hs) =>
          call('post', '/classes', {
            name: 'Lớp mới',
            studentIds: [hs],
          }).expect(201),
      ];
      for (const [i, add] of ways.entries()) {
        jest.setSystemTime(NOW);
        const hs = await person();
        if (i === 2) await change(hs, { status: 'graduated' }).expect(200);
        else await pause(hs).expect(200);
        after(1);
        await add(hs);
        expect(await get(`/users/${hs}`)).toMatchObject({
          learningStatus: 'active',
          expectedReturnAt: null,
        });
        expect((await timeline(hs)).map((t) => t.type)).toEqual([
          'status',
          'joined',
          'status',
        ]);
      }
    });
  });

  describe('danh sách và hồ sơ', () => {
    it('GET /users: lọc, đếm theo các bộ lọc khác, đủ ba trường ở cả hai cách gọi', async () => {
      const branchId = String(new Types.ObjectId());
      const ids = await Promise.all(
        Array.from({ length: 5 }, () => person({ branchId })),
      );
      await person({ role: 'teacher', branchId });
      await pause(ids[0]).expect(200);
      await pause(ids[1]).expect(200);
      await change(ids[2], { status: 'left', reason: 'moved' }).expect(200);
      const counts = { active: 2, paused: 2, left: 1, graduated: 0 };
      const base = `/users?page=1&limit=50&role=student&branchId=${branchId}`;
      const all = await get(base);
      expect(all).toMatchObject({ total: 5, learningStatusCounts: counts });
      const paused = await get(`${base}&learningStatus=paused`);
      expect(paused).toMatchObject({ total: 2, learningStatusCounts: counts });
      expect(paused.items[0]).toMatchObject({
        learningStatus: 'paused',
        learningStatusAt: NOW.toISOString(),
        expectedReturnAt: '2027-03-01T00:00:00.000Z',
      });
      expect((await get(`${base}&learningStatus=active`)).total).toBe(2);
      const { name } = (await users.findById(ids[0]).lean())!;
      expect(
        (await get(`${base}&q=${encodeURIComponent(name)}`))
          .learningStatusCounts.left,
      ).toBe(0);
      expect(
        await get(`/users?page=1&branchId=${branchId}`),
      ).not.toHaveProperty('learningStatusCounts');
      await call('get', `${base}&learningStatus=abc`).expect(400);

      const unpaged = await get(`/users?role=student&branchId=${branchId}`);
      expect(unpaged).toHaveLength(5);
      for (const u of unpaged) {
        expect(u).toHaveProperty('learningStatusAt');
        expect(u).toHaveProperty('expectedReturnAt');
        expect(['active', 'paused', 'left']).toContain(u.learningStatus);
        expect(u).not.toHaveProperty('learningStatusHistory');
      }
      expect(
        await get(
          `/users?role=student&branchId=${branchId}&learningStatus=left`,
        ),
      ).toHaveLength(1);
      expect(
        (await get(`/users?branchId=${branchId}&learningStatus=active`)).length,
      ).toBe(2);
    });

    it('phụ huynh, học sinh thấy trạng thái nhưng không thấy lý do, ghi chú; không sửa được qua đường khác', async () => {
      const hs = await person();
      const parent = await person({ role: 'parent', childrenIds: [hs] });
      const teacher = await person({ role: 'teacher' });
      await Promise.all([hs, parent, teacher].map(login));
      await pause(hs, {
        reason: 'other',
        note: 'Chuyện riêng gia đình',
      }).expect(200);
      const child = (await get(`/users/parent/${parent}/children`, parent))[0];
      const own = await get(`/users/${hs}`, hs);
      for (const view of [child, own]) {
        expect(view).toMatchObject({
          learningStatus: 'paused',
          learningStatusAt: NOW.toISOString(),
          expectedReturnAt: '2027-03-01T00:00:00.000Z',
        });
        expect(JSON.stringify(view)).not.toContain('Chuyện riêng');
        expect(JSON.stringify(view)).not.toContain('learningStatusHistory');
      }
      for (const who of [hs, parent]) {
        const items = await timeline(hs, who);
        expect(items).toHaveLength(1);
        expect(items[0]).not.toHaveProperty('reason');
        expect(items[0]).not.toHaveProperty('note');
      }
      expect((await timeline(hs))[0]).toMatchObject({
        reason: 'other',
        note: 'Chuyện riêng gia đình',
      });
      for (const who of [hs, parent, teacher]) {
        await call(
          'patch',
          `/users/${hs}/learning-status`,
          { status: 'active', effectiveAt: '2027-01-13' },
          who,
        ).expect(403);
        await call('get', `/users/${hs}/leave-preview`, undefined, who).expect(
          403,
        );
      }
      await call(
        'get',
        `/users/${hs}/learning-history`,
        undefined,
        teacher,
      ).expect(403);
      await call('patch', `/users/${hs}`, { learningStatus: 'active' }).expect(
        400,
      );
      await call(
        'patch',
        '/users/me/profile',
        { learningStatus: 'active' },
        hs,
      ).expect(400);
    });
  });

  describe('lịch sử và lớp đã học', () => {
    it('bảo lưu rồi học lại trong cùng ngày: mới nhất trước, cùng lúc thì dòng ghi sau đứng trước', async () => {
      for (const step of [0, 1]) {
        jest.setSystemTime(NOW);
        const hs = await person();
        const c = await makeClass(hs);
        await pause(hs).expect(200);
        after(step);
        await change(hs, { status: 'active' }).expect(200);
        after(step * 2);
        await call('post', `/classes/${c}/students`, { studentId: hs }).expect(
          201,
        );
        const kinds = (await timeline(hs)).map((i) => i.status ?? i.type);
        if (step === 1) {
          expect(kinds).toEqual([
            'joined',
            'active',
            'paused',
            'left_class',
            'joined',
          ]);
        } else {
          // Mọi dòng cùng một thời điểm tới từng mili giây: trạng thái vẫn đúng thứ tự ghi, và ổn định.
          const states = kinds.filter((k) => k === 'active' || k === 'paused');
          expect(states).toEqual(['active', 'paused']);
          expect(kinds[kinds.length - 1]).toBe('joined');
          for (let i = 0; i < 3; i++) {
            expect((await timeline(hs)).map((x) => x.status ?? x.type)).toEqual(
              kinds,
            );
          }
        }
      }
    });

    it('ghi ngày đã qua: các dòng cùng ngày vẫn theo thứ tự ghi', async () => {
      const hs = await person();
      const c = await makeClass(hs);
      await pause(hs, { effectiveAt: '2027-01-11' }).expect(200);
      after(5);
      await change(hs, {
        status: 'left',
        reason: 'fee',
        effectiveAt: '2027-01-11',
      }).expect(200);
      const items = await timeline(hs);
      expect(items.map((i) => i.status ?? i.type)).toEqual([
        'left',
        'paused',
        'left_class',
        'joined',
      ]);
      expect(items[2]).toMatchObject({
        type: 'left_class',
        classId: c,
        at: vn('2027-01-11', '23:59').toISOString(),
        joinedAt: vn('2026-10-01').toISOString(),
        reason: 'schedule',
      });
    });

    it('ghi bù việc rời lớp sau khi đã bảo lưu: cùng ngày thì dòng ghi sau đứng trước', async () => {
      const hs = await person();
      const ended = await makeClass(hs, { status: 'completed' });
      await pause(hs, { effectiveAt: '2027-01-11' }).expect(200);
      after(5);
      await call('post', `/classes/${ended}/students/${hs}/leave`, {
        leftAt: '2027-01-11',
        reason: 'moved',
      }).expect(201);
      expect((await timeline(hs)).map((i) => i.type)).toEqual([
        'left_class',
        'status',
        'joined',
      ]);
    });

    it('lớp cũ: chỉ dữ liệu của đúng em, đúng khoảng ngày; không mở quyền vào lớp', async () => {
      const hs = await person();
      const mate = await person();
      const parent = await person({ role: 'parent', childrenIds: [hs] });
      const other = await person({ role: 'parent', childrenIds: [mate] });
      const teacher = await person({ role: 'teacher' });
      const c = await makeClass(
        hs,
        { studentIds: [oid(hs), oid(mate)], teacherId: oid(teacher) },
        '2026-12-08',
      );
      await Promise.all([hs, mate, parent, other, teacher].map(login));
      const lesson = async (
        day: string,
        marks: Record<string, string>,
        extra: Json = {},
      ) => {
        const session = await sessions.create({
          classId: oid(c),
          startTime: vn(day, '08:00'),
          endTime: vn(day, '09:30'),
          type: 'regular',
          status: 'approved',
          requestedBy: oid(adminId),
          ...extra,
        } as Partial<Session>);
        for (const [studentId, status] of Object.entries(marks)) {
          await attendance.create({
            sessionId: session._id,
            studentId: oid(studentId),
            status,
          } as unknown as Partial<Attendance>);
        }
      };
      await lesson('2026-12-01', { [hs]: 'present' }); // trước ngày vào
      await lesson('2026-12-08', { [hs]: 'present', [mate]: 'absent' }); // đúng ngày vào, trước giờ ghi danh
      await lesson('2026-12-10', { [hs]: 'late', [mate]: 'present' });
      await lesson('2026-12-15', { [hs]: 'absent' });
      await lesson('2026-12-17', { [hs]: 'present' }, { status: 'cancelled' });
      await lesson('2027-01-14', { [hs]: 'present' }); // sau ngày rời
      const grade = (
        studentId: string,
        day: string,
        score: number,
        maxScore = 10,
      ) =>
        grades.create({
          studentId: oid(studentId),
          classId: oid(c),
          score,
          maxScore,
          type: 'manual',
          category: 'giua_ky',
          gradedBy: oid(teacher),
          gradedAt: vn(day),
          feedback: 'Nhận xét riêng',
        } as unknown as Partial<Grade>);
      await grade(hs, '2026-12-01', 1);
      await grade(hs, '2026-12-20', 8);
      await grade(hs, '2027-01-05', 17, 20);
      await grade(hs, '2027-01-20', 1);
      await grade(mate, '2026-12-20', 2);

      await pause(hs, {
        reason: 'other',
        note: 'Chuyện riêng gia đình',
      }).expect(200);
      const list = await get(`/users/${hs}/past-classes`, parent);
      expect(list).toEqual([
        {
          enrollmentId: expect.any(String),
          classId: c,
          className: expect.any(String),
          subject: 'Toán',
          joinedAt: vn('2026-12-08').toISOString(),
          leftAt: NOW.toISOString(),
        },
      ]);
      const path = `/users/${hs}/past-classes/${list[0].enrollmentId}`;
      for (const who of ['admin', hs, parent]) {
        expect(await get(path, who)).toEqual({
          className: list[0].className,
          subject: 'Toán',
          joinedAt: list[0].joinedAt,
          leftAt: list[0].leftAt,
          attendance: { present: 2, total: 3 },
          averageGrade: 8.3, // 25/30
          grades: [
            {
              title: 'Giữa kỳ',
              date: vn('2027-01-05').toISOString(),
              score: 17,
              maxScore: 20,
            },
            {
              title: 'Giữa kỳ',
              date: vn('2026-12-20').toISOString(),
              score: 8,
              maxScore: 10,
            },
          ],
        });
      }
      for (const who of [hs, parent]) {
        const items = await timeline(hs, who);
        expect(items.map((i) => i.type)).toEqual([
          'status',
          'left_class',
          'joined',
        ]);
        for (const item of items) {
          expect(item).not.toHaveProperty('reason');
          expect(item).not.toHaveProperty('note');
        }
      }
      // Người khác, và ghép sai em với lớp cũ.
      for (const who of [mate, other]) {
        for (const p of [
          path,
          `/users/${hs}/past-classes`,
          `/users/${hs}/learning-history`,
        ]) {
          await call('get', p, undefined, who).expect(404);
        }
      }
      await call('get', path, undefined, teacher).expect(403);
      await call(
        'get',
        `/users/${mate}/past-classes/${list[0].enrollmentId}`,
        undefined,
        other,
      ).expect(404);
      await call('get', `/users/${hs}/past-classes/sai`).expect(404);
      await call('get', `/users/${teacher}/past-classes`).expect(404);
      // Lớp đang học của em khác không có trong danh sách lớp cũ.
      expect(await get(`/users/${mate}/past-classes`, other)).toEqual([]);
      // Không mở quyền vào lớp.
      for (const who of [hs, parent]) {
        await call('get', `/classes/${c}`, undefined, who).expect(404);
        expect(await get('/classes', who)).toEqual([]);
      }
    });

    it('chưa có điểm thì null; dữ liệu cũ không có ngày vào thì để trống, không đoán', async () => {
      const hs = await person();
      const c = await makeClass(hs, {
        enrollments: [
          {
            studentId: oid(hs),
            enrolledAt: vn('2026-10-01'),
            enrolledAtSource: 'createdAt',
          },
        ],
      });
      expect(await timeline(hs)).toEqual([]);
      expect(await get(`/users/${hs}/past-classes`)).toEqual([]);
      await call('delete', `/classes/${c}/students/${hs}`).expect(200);
      const [past] = await get(`/users/${hs}/past-classes`);
      expect(past).toMatchObject({ classId: c, joinedAt: null });
      expect(
        await get(`/users/${hs}/past-classes/${past.enrollmentId}`),
      ).toMatchObject({
        attendance: { present: 0, total: 0 },
        averageGrade: null,
        grades: [],
      });
      expect((await timeline(hs)).map((i) => i.type)).toEqual(['left_class']);
    });

    it('rời lớp dở dang: còn trong lớp thì chưa tính là lớp cũ, đã ra khỏi lớp thì tính', async () => {
      const hs = await person();
      const c = await makeClass(hs);
      await history.create({
        classId: oid(c),
        studentId: oid(hs),
        className: 'Lớp dở',
        joinedAt: vn('2026-10-01'),
        joinedAtSource: 'exact',
        leftAt: NOW,
        reason: 'moved',
        done: false,
      } as Partial<EnrollmentHistory>);
      expect(await get(`/users/${hs}/past-classes`)).toEqual([]);
      await classes.updateOne(
        { _id: oid(c) },
        { studentIds: [], enrollments: [] },
      );
      expect(await get(`/users/${hs}/past-classes`)).toHaveLength(1);
    });
  });
});
