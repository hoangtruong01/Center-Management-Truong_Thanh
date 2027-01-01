import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as ExcelJS from 'exceljs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ClassesService } from '../src/classes/classes.service';
import { ClassEntity } from '../src/classes/schemas/class.schema';
import { EnrollmentHistory } from '../src/classes/schemas/enrollment-history.schema';
import { AppValidationPipe } from '../src/common/validation';
import { Notification } from '../src/notifications/schemas/notification.schema';
import { ClassPaymentRequest } from '../src/payment-requests/schemas/class-payment-request.schema';
import { StudentPaymentRequest } from '../src/payment-requests/schemas/student-payment-request.schema';
import { PayosGateway } from '../src/payments/gateways/payos.gateway';
import { PaymentsService } from '../src/payments/payments.service';
import { Payment } from '../src/payments/schemas/payment.schema';
import { pushTextFor } from '../src/push/push.service';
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

/**
 * FIN-05. Hôm nay là thứ 4, 13/01/2027 lúc 10:00 giờ VN. Lớp học thứ 3 và thứ 5, nên tháng 1 có 8
 * buổi: đã học 3 (05, 07, 12), còn 5 (14, 19, 21, 26, 28).
 */
describe('Học phí khi học sinh vào, rời lớp (e2e)', () => {
  const NOW = new Date('2027-01-13T10:00:00+07:00');
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<User>;
  let classes: Model<ClassEntity>;
  let classReqs: Model<ClassPaymentRequest>;
  let charges: Model<StudentPaymentRequest>;
  let payments: Model<Payment>;
  let notes: Model<Notification>;
  let history: Model<EnrollmentHistory>;
  let sessions: Model<Session>;
  let cancelLink: jest.SpyInstance;
  let passwordHash: string;
  let adminId: string;
  let branchId: string;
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

  const person = async (extra: Json = {}): Promise<string> => {
    const n = ++seq;
    const user = await users.create({
      name: `Em ${n}`,
      email: `u${n}@fin05.test`,
      passwordHash,
      role: 'student',
      status: 'active',
      ...extra,
    });
    return String(user._id);
  };
  const login = async (id: string) => {
    const { email } = (await users.findById(id).lean())!;
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: 'Test123!' })
      .expect(201);
    tokens[id] = res.body.accessToken;
  };

  /** Lớp có sẵn một em học từ 01/10/2026. */
  const makeClass = async (extra: Json = {}, joinedAt = '2026-10-01') => {
    const first = await person();
    const cls = await classes.create({
      name: `Lớp ${++seq}`,
      subject: 'Toán',
      fee: FEE,
      status: 'active',
      startDate: new Date('2026-10-01'),
      schedule: TUE_THU,
      studentIds: [oid(first)],
      enrollments: [
        {
          studentId: oid(first),
          enrolledAt: new Date(joinedAt),
          enrolledAtSource: 'exact',
        },
      ],
      ...extra,
    } as Partial<ClassEntity>);
    return { id: String(cls._id), first };
  };
  const bill = async (
    classId: string,
    periodKey: string,
    dueDate?: string,
    extra: Json = {},
  ): Promise<string> =>
    String(
      (
        await call('post', '/payment-requests/class', {
          classId,
          title: `Học phí ${periodKey}`,
          periodKey,
          dueDate,
          ...extra,
        }).expect(201)
      ).body.classRequest._id,
    );
  const chargesOf = (studentId: string) =>
    charges
      .find({ studentId: oid(studentId) })
      .select('+adjustments')
      .sort({ dueDate: 1, createdAt: 1 })
      .lean();
  const brief = async (studentId: string) =>
    (await chargesOf(studentId)).map((c) => [c.title, c.finalAmount, c.status]);
  const members = async (classId: string) =>
    (await classes.findById(classId).lean())!.studentIds.map(String);
  const rowOf = async (classId: string, studentId: string) =>
    (await classes
      .findById(classId)
      .select('+enrollments')
      .lean())!.enrollments.find((e) => String(e.studentId) === studentId);
  const notesOf = (userId: string) =>
    notes
      .find({ userId: oid(userId), dedupeKey: /:(joined|left):/ })
      .sort({ _id: 1 })
      .lean();
  const totals = async (requestId: string) => {
    const r = (await classReqs.findById(requestId).lean())!;
    return [r.totalStudents, r.paidCount, r.totalCollected];
  };
  const preview = (classId: string, sid: string, leftAt?: string) =>
    get(
      `/classes/${classId}/students/${sid}/leave-preview${leftAt ? `?leftAt=${leftAt}` : ''}`,
    );
  const leave = (classId: string, sid: string, body: Json = {}) =>
    call('post', `/classes/${classId}/students/${sid}/leave`, {
      leftAt: '2027-01-13',
      reason: 'moved',
      ...body,
    });
  const openPayment = (sid: string, chargeIds: string[], extra: Json = {}) =>
    payments.create({
      requestIds: chargeIds.map(oid),
      paidBy: oid(sid),
      studentId: oid(sid),
      amount: FEE * chargeIds.length,
      method: 'PAYOS',
      status: 'pending',
      vnpTxnRef: `PAYOS_${1767300000000000 + ++seq}`,
      ...extra,
    } as Partial<Payment>);

  /** Ba khoản như bản nháp: tháng 12 quá hạn, tháng 1 đang học, tháng 2 chưa học. */
  const threeMonths = async (extra: Json = {}) => {
    const { id, first } = await makeClass(extra);
    const dec = await bill(id, '2026-12', '2026-12-10');
    const jan = await bill(id, '2027-01', '2027-01-10');
    const feb = await bill(id, '2027-02', '2027-02-10');
    const [c12, c1, c2] = (await chargesOf(first)).map((c) => String(c._id));
    return { id, hs: first, dec, jan, feb, c12, c1, c2 };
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
    cancelLink = jest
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
    classReqs = app.get(getModelToken(ClassPaymentRequest.name));
    charges = app.get(getModelToken(StudentPaymentRequest.name));
    payments = app.get(getModelToken(Payment.name));
    notes = app.get(getModelToken(Notification.name));
    history = app.get(getModelToken(EnrollmentHistory.name));
    sessions = app.get(getModelToken(Session.name));
    await Promise.all(
      [
        users,
        notes,
        app.get<Model<unknown>>(getModelToken('ApprovalRequest')),
      ].map((m) => m.init()),
    );
    passwordHash = await bcrypt.hash('Test123!', 4);
    adminId = await person({ role: 'admin', name: 'Cô Quản' });
    await login(adminId);
    tokens.admin = tokens[adminId];
    branchId = String(
      (
        await call('post', '/branches', {
          name: 'Cơ sở 1',
          address: 'Số 1',
          phone: '0900000000',
        }).expect(201)
      ).body._id,
    );
  }, 60000);

  // Đồng hồ đứng yên trong một bài, nhích lên giữa các bài để createdAt có thứ tự.
  let minutes = 0;
  const tick = (m = 1) =>
    jest.setSystemTime(new Date(+NOW + (minutes += m) * 60_000));
  /** Nhảy sang ngày khác: phiên cũ hết hạn nên đăng nhập lại. */
  const jump = async (at: string) => {
    jest.setSystemTime(new Date(at));
    await login(adminId);
    tokens.admin = tokens[adminId];
  };
  beforeEach(() => {
    jest.setSystemTime(NOW);
    minutes = 0;
    cancelLink.mockClear();
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
    await mongo?.stop();
    jest.useRealTimers();
  });

  describe('vào lớp', () => {
    const setup = async (policy?: string) => {
      const c = await makeClass(policy ? { midTermFeePolicy: policy } : {});
      const dec = await bill(c.id, '2026-12', '2026-12-10');
      const jan = await bill(c.id, '2027-01', '2027-01-10');
      const feb = await bill(c.id, '2027-02', '2027-02-10');
      const hs = await person({ name: 'Trần Minh Châu' });
      const parent = await person({ role: 'parent', childrenIds: [hs] });
      return { ...c, dec, jan, feb, hs, parent };
    };

    it('xem trước theo ba cách tính, không ghi gì; thiếu cài đặt thì thu đủ', async () => {
      const s = await setup();
      await classes.collection.updateOne(
        { _id: oid(s.id) },
        { $unset: { midTermFeePolicy: 1 } },
      );
      const path = `/classes/${s.id}/students/${s.hs}/fee-preview`;
      const full = await get(path);
      expect(full).toMatchObject({
        policy: 'full',
        classPolicy: 'full',
        total: FEE * 2,
      });
      expect(full.charges).toEqual([
        {
          classPaymentRequestId: s.jan,
          title: 'Học phí 2027-01',
          periodKey: '2027-01',
          dueDate: '2027-01-20T00:00:00.000Z',
          dueDateShifted: true,
          remainingSessions: 5,
          totalSessions: 8,
          baseAmount: FEE,
          discountAmount: 0,
          finalAmount: FEE,
          skipped: false,
        },
        {
          classPaymentRequestId: s.feb,
          title: 'Học phí 2027-02',
          periodKey: '2027-02',
          dueDate: '2027-02-10T00:00:00.000Z',
          dueDateShifted: false,
          remainingSessions: 8,
          totalSessions: 8,
          baseAmount: FEE,
          discountAmount: 0,
          finalAmount: FEE,
          skipped: false,
        },
      ]);
      const partial = await get(`${path}?policy=by_remaining_sessions`);
      expect(partial).toMatchObject({
        policy: 'by_remaining_sessions',
        classPolicy: 'full',
        total: 937_000 + FEE,
      });
      const none = await get(`${path}?policy=none`);
      expect(none.total).toBe(FEE);
      expect(none.charges[0]).toMatchObject({ skipped: true, finalAmount: 0 });
      await call('get', `${path}?policy=abc`).expect(400);
      expect(await chargesOf(s.hs)).toEqual([]);
    });

    it('thêm một em: tạo khoản theo cách của lớp, bỏ tháng đã qua, báo một lần cho mỗi người', async () => {
      const s = await setup('by_remaining_sessions');
      const { body } = await call('post', `/classes/${s.id}/students`, {
        studentId: s.hs,
      }).expect(201);
      expect(body.feeResult).toEqual({
        createdCount: 2,
        total: 937_000 + FEE,
      });
      expect(body.studentIds).toHaveLength(2);
      expect(JSON.stringify(body)).not.toContain('feePending');

      const [jan, feb] = await chargesOf(s.hs);
      expect(jan).toMatchObject({
        baseAmount: 937_000,
        finalAmount: 937_000,
        status: 'pending',
        studentName: 'Trần Minh Châu',
        dueDate: new Date('2027-01-20'),
      });
      expect(feb).toMatchObject({
        finalAmount: FEE,
        dueDate: new Date('2027-02-10'),
      });
      expect(await totals(s.dec)).toEqual([1, 0, 0]);
      expect(await totals(s.jan)).toEqual([2, 0, 0]);
      const snap = (await classReqs.findById(s.jan).lean())!.financialSnapshot!;
      expect(snap.listedRevenue).toBe(FEE + 937_000);
      expect(snap.outstandingAmount).toBe(FEE + 937_000);

      for (const [who, name] of [
        [s.hs, 'Em'],
        [s.parent, 'Trần Minh Châu'],
      ]) {
        const list = await notesOf(who);
        expect(list).toHaveLength(1);
        expect(list[0].body).toMatch(new RegExp(`^${name} đã vào lớp`));
        expect(list[0].body).toContain('937.000đ, hạn nộp 20/01/2027');
        expect(list[0].body).toContain('1.500.000đ, hạn nộp 10/02/2027');
        expect(list[0].link).toBe(
          `/(tabs)/payments?child=${s.hs}&request=${jan._id}`,
        );
        expect(pushTextFor(list[0] as never).body).not.toMatch(/\d{3}đ/);
      }
      expect((await rowOf(s.id, s.hs))!.feePending).toBeUndefined();
    });

    it('đổi cách tính riêng cho em thì cài đặt của lớp giữ nguyên', async () => {
      const s = await setup('by_remaining_sessions');
      const { body } = await call('post', `/classes/${s.id}/students`, {
        studentId: s.hs,
        feePolicy: 'none',
      }).expect(201);
      expect(body.feeResult).toEqual({ createdCount: 1, total: FEE });
      expect(body.midTermFeePolicy).toBe('by_remaining_sessions');
      expect(await brief(s.hs)).toEqual([['Học phí 2027-02', FEE, 'pending']]);
    });

    it('thêm nhiều, PATCH lớp: dùng cách tính của lớp; PATCH không đổi em nào thì không tạo gì', async () => {
      const s = await setup('by_remaining_sessions');
      const more = await person();
      const bulk = await call('post', `/classes/${s.id}/students/bulk`, {
        studentIds: [s.hs, more, s.first],
      }).expect(201);
      expect(bulk.body.feeResult).toEqual({
        createdCount: 4,
        total: 2 * (937_000 + FEE),
      });
      const viaPatch = await person();
      const studentIds = [s.first, s.hs, more, viaPatch];
      for (let i = 0; i < 2; i++) {
        await call('patch', `/classes/${s.id}`, { studentIds }).expect(200);
      }
      for (const id of [s.hs, more, viaPatch]) {
        expect(await brief(id)).toEqual([
          ['Học phí 2027-01', 937_000, 'pending'],
          ['Học phí 2027-02', FEE, 'pending'],
        ]);
      }
      expect(await brief(s.first)).toHaveLength(3);
      expect(await totals(s.jan)).toEqual([4, 0, 0]);
    });

    it('nhập Excel vào lớp: có khoản thu như thêm tay', async () => {
      const s = await setup('by_remaining_sessions');
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('hs');
      ws.addRow(['Họ tên', 'Email', 'Ngày sinh']);
      ws.addRow(['Em Excel', 'excel@fin05.test', '2012-01-15']);
      const res = await request(app.getHttpServer())
        .post('/imports/users')
        .set('Authorization', `Bearer ${tokens.admin}`)
        .field({ role: 'student', branchId, classId: s.id })
        .attach('file', Buffer.from(await wb.xlsx.writeBuffer()), {
          filename: 'hs.xlsx',
          contentType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        })
        .expect(201);
      expect(res.body).toMatchObject({ successful: 1, enrolled: 1 });
      const hs = (await users.findOne({ email: 'excel@fin05.test' }).lean())!;
      expect(await brief(String(hs._id))).toEqual([
        ['Học phí 2027-01', 937_000, 'pending'],
        ['Học phí 2027-02', FEE, 'pending'],
      ]);
    });

    it('buổi đã huỷ không tính, buổi bù có tính; buổi trong ngày vào lớp tính là còn lại', async () => {
      const s = await setup('by_remaining_sessions');
      const at = (day: string, time: string) =>
        new Date(`2027-01-${day}T${time}:00+07:00`);
      const session = (day: string, from: string, to: string, extra: Json) =>
        sessions.create({
          classId: oid(s.id),
          startTime: at(day, from),
          endTime: at(day, to),
          type: 'regular',
          requestedBy: oid(adminId),
          ...extra,
        } as Partial<Session>);
      await session('19', '18:00', '19:30', { status: 'cancelled' });
      await session('13', '08:00', '09:00', {
        type: 'makeup',
        status: 'approved',
      });
      await session('23', '08:00', '09:00', {
        type: 'makeup',
        status: 'pending',
      });
      const { charges: list } = await get(
        `/classes/${s.id}/students/${s.hs}/fee-preview`,
      );
      expect(list[0]).toMatchObject({
        remainingSessions: 5, // 13, 14, 21, 26, 28
        totalSessions: 8, // bớt 19, thêm 13
        finalAmount: 937_000,
      });
    });

    it('lớp không có lịch thì thu đủ; đã hết buổi trong tháng thì không thu tháng này', async () => {
      const noSchedule = await makeClass({
        midTermFeePolicy: 'by_remaining_sessions',
        schedule: [],
      });
      await bill(noSchedule.id, '2027-01', '2027-01-20');
      const hs = await person();
      const a = await get(
        `/classes/${noSchedule.id}/students/${hs}/fee-preview`,
      );
      expect(a.charges[0]).toMatchObject({
        totalSessions: 0,
        finalAmount: FEE,
      });

      const s = await setup('by_remaining_sessions');
      await jump('2027-01-30T10:00:00+07:00');
      const b = await get(`/classes/${s.id}/students/${s.hs}/fee-preview`);
      expect(b.charges[0]).toMatchObject({ skipped: true, finalAmount: 0 });
      expect(b.total).toBe(FEE);
    });

    it('khoản không theo tháng: chỉ lấy khi còn hạn, thu đủ', async () => {
      const c = await makeClass({ midTermFeePolicy: 'by_remaining_sessions' });
      await bill(c.id, 'Giáo trình', '2027-01-13');
      await bill(c.id, 'Đồng phục', '2027-01-12');
      const old = await bill(c.id, 'Cũ', '2027-01-25');
      await classReqs.collection.updateOne(
        { _id: oid(old) },
        { $unset: { periodKey: 1, activePeriodKey: 1 } },
      );
      const hs = await person();
      const { body } = await call('post', `/classes/${c.id}/students`, {
        studentId: hs,
      }).expect(201);
      expect(body.feeResult).toEqual({ createdCount: 2, total: 2 * FEE });
      expect((await brief(hs)).map((c) => c[0])).toEqual([
        'Học phí Giáo trình',
        'Học phí Cũ',
      ]);
    });

    it('học bổng áp dụng sau bước tính theo buổi; học bổng 100% thì không phải đóng', async () => {
      const s = await setup('by_remaining_sessions');
      const half = await person({
        hasScholarship: true,
        scholarshipPercent: 50,
        scholarshipType: 'poor_family',
      });
      const free = await person({
        hasScholarship: true,
        scholarshipPercent: 100,
        scholarshipType: 'orphan',
      });
      for (const studentId of [half, free]) {
        await call('post', `/classes/${s.id}/students`, { studentId }).expect(
          201,
        );
      }
      expect(await brief(half)).toEqual([
        ['Học phí 2027-01', 468_500, 'pending'],
        ['Học phí 2027-02', 750_000, 'pending'],
      ]);
      expect((await chargesOf(half))[0]).toMatchObject({
        baseAmount: 937_000,
        discountAmount: 468_500,
      });
      expect((await brief(free)).map((c) => [c[1], c[2]])).toEqual([
        [0, 'paid'],
        [0, 'paid'],
      ]);
      // Vượt trần học bổng của lớp: vẫn thêm được em, khoản của các em khác không bị rút lại.
      const jan = (await classReqs.findById(s.jan).lean())!;
      expect(jan.status).toBe('active');
      expect(jan.financialSnapshot!.isCapExceeded).toBe(true);
      expect(await notesOf(free)).toMatchObject([
        {
          title: 'Vào lớp mới',
          dedupeKey: expect.stringMatching(/^class:joined:/),
        },
      ]);
    });

    it('gọi song song: không tạo trùng khoản thu, số của lớp đúng', async () => {
      const s = await setup();
      const add = () =>
        call('post', `/classes/${s.id}/students`, { studentId: s.hs });
      const bulk = () =>
        call('post', `/classes/${s.id}/students/bulk`, { studentIds: [s.hs] });
      const patch = () =>
        call('patch', `/classes/${s.id}`, { studentIds: [s.first, s.hs] });
      const results = await Promise.all([
        add(),
        bulk(),
        patch(),
        add(),
        bulk(),
      ]);
      expect(results.every((r) => r.status < 500)).toBe(true);
      expect(await brief(s.hs)).toHaveLength(2);
      expect(await totals(s.jan)).toEqual([2, 0, 0]);
      expect(await notesOf(s.parent)).toHaveLength(1);
    });

    it('nhiều em vào cùng lúc: số của lớp đúng', async () => {
      const s = await setup();
      const ids = await Promise.all(Array.from({ length: 8 }, () => person()));
      await Promise.all(
        ids.map((studentId) =>
          call('post', `/classes/${s.id}/students`, { studentId }).expect(201),
        ),
      );
      expect(await totals(s.jan)).toEqual([9, 0, 0]);
      const snap = (await classReqs.findById(s.jan).lean())!.financialSnapshot!;
      expect(snap.outstandingAmount).toBe(9 * FEE);
    });

    it('em bị gỡ đúng lúc đang tạo khoản: không để lại khoản nào phải đóng', async () => {
      const s = await setup();
      const real = charges.insertMany.bind(charges) as (
        ...args: unknown[]
      ) => Promise<unknown>;
      const spy = jest
        .spyOn(charges, 'insertMany')
        .mockImplementationOnce((async (...args: unknown[]) => {
          await classes.updateOne(
            { _id: oid(s.id) },
            { $pull: { studentIds: oid(s.hs) } },
          );
          return real(...args);
        }) as never);
      await call('post', `/classes/${s.id}/students`, { studentId: s.hs });
      spy.mockRestore();
      expect((await brief(s.hs)).map((c) => c[2])).toEqual([
        'cancelled',
        'cancelled',
      ]);
      expect((await totals(s.jan))[0]).toBe(1);
    });

    it('tạo khoản bị lỗi giữa chừng: thêm lại thì làm nốt theo đúng cách tính đã chọn', async () => {
      const s = await setup();
      const spy = jest
        .spyOn(charges, 'insertMany')
        .mockRejectedValueOnce(new Error('mất kết nối'));
      const body = { studentId: s.hs, feePolicy: 'by_remaining_sessions' };
      await call('post', `/classes/${s.id}/students`, body).expect(500);
      spy.mockRestore();
      expect(await members(s.id)).toContain(s.hs);
      expect(await brief(s.hs)).toEqual([]);
      const again = await call('post', `/classes/${s.id}/students`, body);
      expect(again.status).toBe(201);
      expect(again.body.feeResult.total).toBe(937_000 + FEE);
      await call('post', `/classes/${s.id}/students`, body).expect(400);
      expect(await brief(s.hs)).toHaveLength(2);
    });

    it('khoản chờ duyệt ngoại lệ: chưa tạo lúc vào, lúc duyệt thì có đủ em và được báo', async () => {
      const c = await makeClass({ midTermFeePolicy: 'none' });
      await users.updateOne(
        { _id: oid(c.first) },
        {
          hasScholarship: true,
          scholarshipPercent: 90,
          scholarshipType: 'orphan',
        },
      );
      const id = await bill(c.id, '2027-01', '2027-01-20', {
        capExceedPolicy: 'request_exception',
      });
      expect((await classReqs.findById(id).lean())!.status).toBe(
        'pending_exception',
      );
      tick();
      const [hs, gone, none] = [await person(), await person(), await person()];
      for (const studentId of [hs, gone]) {
        await call('post', `/classes/${c.id}/students`, {
          studentId,
          feePolicy: 'by_remaining_sessions',
        }).expect(201);
      }
      await call('post', `/classes/${c.id}/students`, {
        studentId: none,
      }).expect(201);
      expect(await brief(hs)).toEqual([]);
      await leave(c.id, gone).expect(201);
      tick();
      await call(
        'patch',
        `/payment-requests/class/${id}/exception/approve`,
      ).expect(200);
      expect(await brief(hs)).toEqual([
        ['Học phí 2027-01', 937_000, 'pending'],
      ]);
      expect(await brief(gone)).toEqual([]);
      expect(await brief(none)).toEqual([]);
      expect((await totals(id))[0]).toBe(2);
      expect(
        await notes.countDocuments({
          userId: oid(hs),
          dedupeKey: /^payment:opened:/,
        }),
      ).toBe(1);
    });

    it('cài đặt của lớp: tạo, sửa, đọc; chỉ admin thấy', async () => {
      const { body: made } = await call('post', '/classes', {
        name: 'Lớp mới',
        midTermFeePolicy: 'none',
      }).expect(201);
      expect(made.midTermFeePolicy).toBe('none');
      const { body: changed } = await call('patch', `/classes/${made._id}`, {
        midTermFeePolicy: 'by_remaining_sessions',
      }).expect(200);
      expect(changed.midTermFeePolicy).toBe('by_remaining_sessions');
      await call('patch', `/classes/${made._id}`, {
        midTermFeePolicy: 'x',
      }).expect(400);

      const s = await setup('none');
      await login(s.first);
      const list = await get('/classes');
      expect(list.find((c: Json) => c._id === s.id).midTermFeePolicy).toBe(
        'none',
      );
      expect((await get('/classes?page=1&limit=5')).items[0]).toHaveProperty(
        'midTermFeePolicy',
      );
      expect((await get(`/classes/${s.id}`)).midTermFeePolicy).toBe('none');
      expect(await get(`/classes/${s.id}`, s.first)).not.toHaveProperty(
        'midTermFeePolicy',
      );
      expect((await get('/classes', s.first))[0]).not.toHaveProperty(
        'midTermFeePolicy',
      );
      // Lớp cũ chưa có cài đặt: thu đủ, ở cả danh sách, phân trang và chi tiết.
      await classes.collection.updateOne(
        { _id: oid(s.id) },
        { $unset: { midTermFeePolicy: 1 } },
      );
      const everywhere = [
        ...(await get('/classes')),
        ...(await get('/classes?page=1&limit=100')).items,
        await get(`/classes/${s.id}`),
      ].filter((c: Json) => c._id === s.id);
      expect(everywhere.map((c: Json) => c.midTermFeePolicy)).toEqual([
        'full',
        'full',
        'full',
      ]);
      const base = `/classes/${s.id}/students/${s.first}`;
      await call('get', `${base}/fee-preview`, undefined, s.first).expect(403);
      await call('get', `${base}/leave-preview`, undefined, s.first).expect(
        403,
      );
      await call('post', `${base}/leave`, {}, s.first).expect(403);
    });
  });

  describe('rời lớp', () => {
    it('xem trước đúng như bản nháp', async () => {
      const s = await threeMonths();
      const res = await preview(s.id, s.hs);
      expect(res).toEqual({
        blocked: false,
        remainingTotal: FEE * 2,
        unpaid: [
          {
            studentPaymentRequestId: s.c12,
            title: 'Học phí 2026-12',
            periodKey: '2026-12',
            dueDate: '2026-12-10T00:00:00.000Z',
            overdue: true,
            finalAmount: FEE,
            heldSessions: 10,
            totalSessions: 10,
            allowedActions: ['keep', 'cancel'],
            defaultAction: 'keep',
            amounts: { keep: FEE, by_sessions: FEE, cancel: 0 },
            blockedReason: null,
          },
          expect.objectContaining({
            studentPaymentRequestId: s.c1,
            overdue: true,
            heldSessions: 3,
            totalSessions: 8,
            allowedActions: ['keep', 'by_sessions', 'cancel'],
            defaultAction: 'keep',
            amounts: { keep: FEE, by_sessions: 562_000, cancel: 0 },
          }),
          expect.objectContaining({
            studentPaymentRequestId: s.c2,
            heldSessions: 0,
            allowedActions: ['cancel'],
            defaultAction: 'cancel',
          }),
        ],
      });
      // Đổi ngày rời thì số buổi đổi theo.
      const earlier = await preview(s.id, s.hs, '2027-01-06');
      expect(earlier.unpaid[1].heldSessions).toBe(1);
      const lastYear = await preview(s.id, s.hs, '2026-12-31');
      expect(lastYear.unpaid.map((c: Json) => c.allowedActions.length)).toEqual(
        [3, 1, 1],
      );
    });

    it('rời lớp: tính theo buổi, tự huỷ tháng chưa học, đóng link cũ, ghi lịch sử, báo một lần', async () => {
      const s = await threeMonths();
      const parent = await person({ role: 'parent', childrenIds: [s.hs] });
      const stale = await openPayment(s.hs, [s.c1, s.c2]);
      const kept = await openPayment(s.hs, [s.c12]);
      const { body } = await leave(s.id, s.hs, {
        reason: 'other',
        note: 'Gia đình chuyển vào Nam',
        charges: [
          {
            studentPaymentRequestId: s.c1,
            action: 'by_sessions',
            expectedAmount: FEE,
          },
        ],
      }).expect(201);
      expect(body).toMatchObject({
        changedCharges: 2,
        cancelledPayments: 1,
        remainingTotal: FEE + 562_000,
      });
      expect(await members(s.id)).toEqual([]);
      expect(await rowOf(s.id, s.hs)).toBeUndefined();
      expect(await brief(s.hs)).toEqual([
        ['Học phí 2026-12', FEE, 'pending'],
        ['Học phí 2027-01', 562_000, 'pending'],
        ['Học phí 2027-02', FEE, 'cancelled'],
      ]);
      const [, jan, feb] = await chargesOf(s.hs);
      expect(jan.adjustments).toMatchObject([
        { action: 'adjust', from: FEE, to: 562_000, by: oid(adminId) },
      ]);
      expect(feb.adjustments).toMatchObject([{ from: FEE, to: 0 }]);
      expect(feb.cancelReason).toBe('Rời lớp 13/01/2027');
      expect((await payments.findById(stale._id).lean())!.status).toBe(
        'cancelled',
      );
      expect((await payments.findById(kept._id).lean())!.status).toBe(
        'pending',
      );
      expect(cancelLink).toHaveBeenCalledTimes(1);

      expect(await history.find({ studentId: oid(s.hs) }).lean()).toMatchObject(
        [
          {
            _id: oid(body.enrollmentId),
            classId: oid(s.id),
            subject: 'Toán',
            joinedAt: new Date('2026-10-01'),
            leftAt: NOW,
            reason: 'other',
            note: 'Gia đình chuyển vào Nam',
            by: oid(adminId),
            done: true,
          },
        ],
      );
      for (const who of [s.hs, parent]) {
        const list = await notesOf(who);
        expect(list).toHaveLength(1);
        expect(list[0].body).toContain(
          'từ 13/01/2027. Đã huỷ: Học phí 2027-02. Còn phải đóng 2.062.000đ.',
        );
        expect(list[0].body).not.toContain('chuyển vào Nam');
        expect(list[0].link).toBe(
          `/(tabs)/payments?child=${s.hs}&request=${s.c12}`,
        );
      }
      // Gia đình vẫn xem và đóng được khoản còn lại, không thấy lịch sử sửa.
      await login(parent);
      const seen = await get('/payment-requests/my-children', parent);
      expect(seen[0].requests).toHaveLength(3);
      expect(JSON.stringify(seen)).not.toContain('adjustments');
      await leave(s.id, s.hs).expect(409);
    });

    it('các con số tổng và báo cáo công nợ đúng sau khi vào, rời lớp', async () => {
      const s = await threeMonths();
      const more = await person();
      await call('post', `/classes/${s.id}/students`, {
        studentId: more,
      }).expect(201);
      const summary = () =>
        get(`/payment-requests/class/summary?classId=${s.id}`);
      expect((await summary()).unpaidCount).toBe(5);
      await leave(s.id, s.hs, {
        charges: [{ studentPaymentRequestId: s.c1, action: 'by_sessions' }],
      }).expect(201);
      expect(await summary()).toMatchObject({
        unpaidCount: 4,
        overdueAmount: FEE + 562_000,
      });
      const students = await get(`/payment-requests/class/${s.feb}/students`);
      expect(students).toMatchObject({ total: 1, paid: 0, pending: 1 });
      expect(students.students).toHaveLength(2);
      const snap = (await classReqs.findById(s.feb).lean())!.financialSnapshot!;
      expect([snap.listedRevenue, snap.outstandingAmount]).toEqual([FEE, FEE]);

      const file = await request(app.getHttpServer())
        .get(`/reports/tuition-debt.xlsx?classId=${s.id}`)
        .set('Authorization', `Bearer ${tokens.admin}`)
        .buffer(true)
        .parse((res, done) => {
          const parts: Buffer[] = [];
          res.on('data', (d: Buffer) => parts.push(d));
          res.on('end', () => done(null, Buffer.concat(parts)));
        })
        .expect(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(file.body);
      const text = JSON.stringify(
        wb.getWorksheet('Tổng hợp')!.getSheetValues(),
      );
      // 1.500.000 + 562.000 của em đã rời, hai khoản của em mới.
      expect(text).toContain('phải thu 5.062.000đ');
      expect(text).toContain('Tổng nợ quá hạn: 2.062.000đ (1 học sinh)');
    });

    it('DELETE của bản cũ: theo mặc định, lý do "Không ghi lý do"; gọi lại không đổi gì', async () => {
      const s = await threeMonths();
      for (let i = 0; i < 2; i++) {
        await call('delete', `/classes/${s.id}/students/${s.hs}`).expect(200);
      }
      expect((await brief(s.hs)).map((c) => c[2])).toEqual([
        'pending',
        'pending',
        'cancelled',
      ]);
      expect(await history.find({ studentId: oid(s.hs) }).lean()).toMatchObject(
        [{ reason: 'other', note: 'Không ghi lý do', done: true }],
      );
      expect(await notesOf(s.hs)).toHaveLength(1);
    });

    it('bỏ em khỏi danh sách qua PATCH lớp: như cho rời lớp; có tiền mặt đang chờ thì không đổi gì', async () => {
      const s = await threeMonths();
      const other = await person();
      await call('post', `/classes/${s.id}/students`, {
        studentId: other,
      }).expect(201);
      const cash = await openPayment(s.hs, [s.c1], {
        method: 'CASH',
        status: 'pending_cash',
        vnpTxnRef: undefined,
      });
      const patch = (studentIds: string[]) =>
        call('patch', `/classes/${s.id}`, { name: 'Tên khác', studentIds });
      const blocked = await patch([]).expect(409);
      expect(blocked.body.code).toBe('CHARGE_CASH_PENDING');
      expect((await members(s.id)).sort()).toEqual([s.hs, other].sort());
      expect((await classes.findById(s.id).lean())!.name).not.toBe('Tên khác');
      await payments.deleteOne({ _id: cash._id });
      await patch([other]).expect(200);
      expect(await members(s.id)).toEqual([other]);
      expect((await brief(s.hs)).map((c) => c[2])).toEqual([
        'pending',
        'pending',
        'cancelled',
      ]);
      expect(
        await history.countDocuments({ studentId: oid(s.hs), done: true }),
      ).toBe(1);
      expect(await brief(other)).toHaveLength(2);
    });

    it('đang chờ xác nhận tiền mặt: 409 ở mọi đường, không đổi gì', async () => {
      const s = await threeMonths();
      const target = await makeClass({ schedule: [] });
      const cash = await openPayment(s.hs, [s.c12], {
        method: 'CASH',
        status: 'pending_cash',
        vnpTxnRef: undefined,
      });
      const before = await chargesOf(s.hs);
      const seen = await preview(s.id, s.hs);
      expect(seen.blocked).toBe(true);
      expect(seen.unpaid.map((c: Json) => c.blockedReason)).toEqual([
        'CASH_PENDING',
        null,
        null,
      ]);
      const { body: transfer } = await call(
        'post',
        '/admin/class-transfer-requests',
        {
          studentId: s.hs,
          fromClassId: s.id,
          toClassId: target.id,
          reason: 'x',
        },
      ).expect(201);
      for (const res of [
        await leave(s.id, s.hs),
        await call('delete', `/classes/${s.id}/students/${s.hs}`),
        await call(
          'post',
          `/admin/class-transfer-requests/${transfer._id}/approve`,
        ),
      ]) {
        expect([res.status, res.body.code]).toEqual([
          409,
          'CHARGE_CASH_PENDING',
        ]);
      }
      expect(await chargesOf(s.hs)).toEqual(before);
      expect(await members(s.id)).toEqual([s.hs]);
      expect(await members(target.id)).toEqual([target.first]);
      expect((await payments.findById(cash._id).lean())!.status).toBe(
        'pending_cash',
      );
      expect(await history.countDocuments({ studentId: oid(s.hs) })).toBe(0);
    });

    it('yêu cầu tiền mặt tạo xong đúng lúc đang cho rời: trả khoản về như cũ, em vẫn ở lớp', async () => {
      const s = await threeMonths();
      const before = await chargesOf(s.hs);
      const service = app.get(PaymentsService);
      const real = service.awaitingCash.bind(service);
      let n = 0;
      const spy = jest
        .spyOn(service, 'awaitingCash')
        .mockImplementation(async (ids) => {
          if (++n === 2) {
            await openPayment(s.hs, [s.c1], {
              method: 'CASH',
              status: 'pending_cash',
              vnpTxnRef: undefined,
            });
          }
          return real(ids);
        });
      const res = await leave(s.id, s.hs, {
        charges: [{ studentPaymentRequestId: s.c1, action: 'cancel' }],
      });
      spy.mockRestore();
      expect([res.status, res.body.code]).toEqual([409, 'CHARGE_CASH_PENDING']);
      expect(
        (await chargesOf(s.hs)).map((c) => [
          c.status,
          c.finalAmount,
          c.adjustments ?? [],
        ]),
      ).toEqual(before.map((c) => [c.status, c.finalAmount, []]));
      expect(await members(s.id)).toEqual([s.hs]);
      expect((await totals(s.feb))[0]).toBe(1);
    });

    it('tiền PayOS về đúng lúc đang cho rời: khoản vừa đóng giữ nguyên, khoản khác trả về như cũ', async () => {
      const s = await threeMonths();
      const real = charges.updateOne.bind(charges);
      let n = 0;
      const spy = jest.spyOn(charges, 'updateOne').mockImplementation(((
        ...args: Parameters<typeof real>
      ) => {
        // Trước lần ghi khoản thứ hai, webhook đã ghi nhận tiền tháng 2.
        if (++n !== 2) return real(...args);
        return charges
          .updateMany(
            { _id: oid(s.c2) },
            { status: 'paid', paidAt: NOW, paymentId: new Types.ObjectId() },
          )
          .then(() => real(...args));
      }) as never);
      const res = await leave(s.id, s.hs, {
        charges: [{ studentPaymentRequestId: s.c1, action: 'by_sessions' }],
      });
      spy.mockRestore();
      expect([res.status, res.body.code]).toEqual([409, 'CHARGE_CHANGED']);
      expect((await brief(s.hs)).map((c) => [c[1], c[2]])).toEqual([
        [FEE, 'pending'],
        [FEE, 'pending'],
        [FEE, 'paid'],
      ]);
      expect(await members(s.id)).toEqual([s.hs]);
      // Tải lại bản xem trước: khoản đã đóng không còn trong danh sách, cho rời được.
      expect((await preview(s.id, s.hs)).unpaid).toHaveLength(2);
      await leave(s.id, s.hs).expect(201);
      expect((await brief(s.hs))[2][2]).toBe('paid');
      expect(await totals(s.feb)).toEqual([1, 1, FEE]);
    });

    it('link đã được trả mà webhook chưa tới: ghi nhận tiền, 409 để xem lại', async () => {
      const s = await threeMonths();
      const open = await openPayment(s.hs, [s.c2]);
      const configured = jest
        .spyOn(PayosGateway.prototype, 'isConfigured', 'get')
        .mockReturnValue(true);
      const link = jest
        .spyOn(PayosGateway.prototype, 'getPaymentLink')
        .mockResolvedValue({ status: 'PAID', amountPaid: FEE } as never);
      const res = await leave(s.id, s.hs);
      configured.mockRestore();
      link.mockRestore();
      expect([res.status, res.body.code]).toEqual([409, 'CHARGE_CHANGED']);
      expect((await payments.findById(open._id).lean())!.status).toBe(
        'success',
      );
      expect((await brief(s.hs))[2][2]).toBe('paid');
      expect(await members(s.id)).toEqual([s.hs]);
    });

    it('tiền về sau khi khoản đã huỷ: ghi nhận và gắn cờ đối soát', async () => {
      const s = await threeMonths();
      await leave(s.id, s.hs).expect(201);
      const late = await openPayment(s.hs, [s.c2], {
        method: 'CASH',
        status: 'pending_cash',
        vnpTxnRef: undefined,
      });
      await call('post', '/payments/cash/confirm', {
        paymentId: String(late._id),
      }).expect(201);
      expect((await payments.findById(late._id).lean())!).toMatchObject({
        status: 'success',
        needsReconciliation: true,
      });
      expect((await brief(s.hs))[2][2]).toBe('cancelled');
    });

    it('hai lần gọi song song: đúng một lần rời, không huỷ hay tính tiền hai lần', async () => {
      for (const other of ['cancel', 'keep', 'by_sessions']) {
        const s = await threeMonths();
        const go = (action: string) =>
          leave(s.id, s.hs, {
            charges: [{ studentPaymentRequestId: s.c1, action }],
          });
        const results = await Promise.all([go('by_sessions'), go(other)]);
        expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
        const won = results[0].status === 201 ? 'by_sessions' : other;
        const [, jan, feb] = await chargesOf(s.hs);
        expect([jan.status, jan.finalAmount]).toEqual(
          {
            by_sessions: ['pending', 562_000],
            keep: ['pending', FEE],
            cancel: ['cancelled', FEE],
          }[won],
        );
        expect(jan.adjustments ?? []).toHaveLength(won === 'keep' ? 0 : 1);
        expect([feb.status, feb.adjustments!.length]).toEqual(['cancelled', 1]);
        expect(
          await history.find({ studentId: oid(s.hs) }).lean(),
        ).toMatchObject([{ done: true }]);
        expect(await notesOf(s.hs)).toHaveLength(1);
        expect((await totals(s.feb))[0]).toBe(0);
      }
    });

    it('lần thứ hai bắt đầu khi lần đầu đã đổi khoản: bị chặn, khoản đã huỷ không sống lại', async () => {
      const s = await threeMonths();
      let resume = () => undefined as void;
      let reached = () => undefined as void;
      const paused = new Promise<void>((resolve) => (reached = resolve));
      const service = app.get(ClassesService) as unknown as {
        pullStudent: (...args: unknown[]) => Promise<unknown>;
      };
      const real = service.pullStudent.bind(service);
      const spy = jest
        .spyOn(service, 'pullStudent')
        .mockImplementationOnce(async (...args) => {
          reached();
          await new Promise<void>((resolve) => (resume = resolve));
          return real(...args);
        });
      const first = leave(s.id, s.hs).then((r) => r);
      await paused;
      const second = await leave(s.id, s.hs);
      expect([second.status, second.body.code]).toEqual([
        409,
        'CHARGE_CHANGED',
      ]);
      resume();
      expect((await first).status).toBe(201);
      spy.mockRestore();
      expect((await brief(s.hs))[2][2]).toBe('cancelled');
      expect(await history.find({ studentId: oid(s.hs) }).lean()).toMatchObject(
        [{ done: true }],
      );
    });

    it('bị dừng hẳn giữa chừng: hết lượt giữ một phút thì làm lại được', async () => {
      const s = await threeMonths();
      const spy = jest
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .spyOn(app.get(ClassesService) as any, 'pullStudent')
        .mockImplementationOnce(() => new Promise(() => undefined));
      await leave(s.id, s.hs)
        .timeout(700)
        .catch(() => undefined);
      spy.mockRestore();
      expect(await members(s.id)).toEqual([s.hs]);
      await leave(s.id, s.hs).expect(409);
      tick(2);
      await leave(s.id, s.hs).expect(201);
      expect((await brief(s.hs)).map((c) => c[2])).toEqual([
        'pending',
        'pending',
        'cancelled',
      ]);
      expect(await totals(s.feb)).toEqual([0, 0, 0]);
      expect(await history.countDocuments({ studentId: oid(s.hs) })).toBe(1);
    });

    it('em đã bị gỡ bằng đường khác ngay trước bước gỡ: 409, khoản về như cũ', async () => {
      const s = await threeMonths();
      const spy = jest
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .spyOn(app.get(ClassesService) as any, 'pullStudent')
        .mockResolvedValueOnce(false);
      const res = await leave(s.id, s.hs);
      spy.mockRestore();
      expect([res.status, res.body.code]).toEqual([
        409,
        'STUDENT_NOT_IN_CLASS',
      ]);
      expect((await brief(s.hs))[2][2]).toBe('pending');
      expect(await history.countDocuments({ studentId: oid(s.hs) })).toBe(0);
    });

    it('lỗi ngay trước khi gỡ: em còn trong lớp, khoản về như cũ, gọi lại thì xong', async () => {
      const s = await threeMonths();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const spy = jest.spyOn(app.get(ClassesService) as any, 'pullStudent');
      spy.mockRejectedValueOnce(new Error('mất kết nối'));
      await leave(s.id, s.hs).expect(500);
      spy.mockRestore();
      expect((await brief(s.hs)).map((c) => c[2])).toEqual([
        'pending',
        'pending',
        'pending',
      ]);
      await leave(s.id, s.hs).expect(201);
      expect(await history.countDocuments({ studentId: oid(s.hs) })).toBe(1);
    });

    it('học bổng, khoản đã sửa tay, khoản được miễn', async () => {
      const s = await threeMonths();
      const change = (id: string, body: Json) =>
        call('patch', `/payment-requests/student/${id}`, {
          reason: 'Lý do riêng',
          expectedAmount: FEE,
          ...body,
        }).expect(200);
      await change(s.c1, { action: 'adjust', newAmount: 400_000 });
      await change(s.c2, { action: 'waive' });
      const { unpaid } = await preview(s.id, s.hs);
      expect(unpaid.map((c: Json) => c.studentPaymentRequestId)).toEqual([
        s.c12,
        s.c1,
      ]);
      // Theo buổi là 562.000đ nhưng không được cao hơn số đang phải đóng.
      expect(unpaid[1].amounts).toEqual({
        keep: 400_000,
        by_sessions: 400_000,
        cancel: 0,
      });
      await leave(s.id, s.hs).expect(201);
      expect((await brief(s.hs)).map((c) => [c[1], c[2]])).toEqual([
        [FEE, 'pending'],
        [400_000, 'pending'],
        [FEE, 'waived'],
      ]);

      const half = await person({
        hasScholarship: true,
        scholarshipPercent: 50,
        scholarshipType: 'poor_family',
      });
      const c = await makeClass({ studentIds: [oid(half)], enrollments: [] });
      const jan = await bill(c.id, '2027-01', '2027-01-10');
      const seen = await preview(c.id, half);
      expect(seen.unpaid[0].amounts).toEqual({
        keep: 750_000,
        by_sessions: 281_000,
        cancel: 0,
      });
      await leave(c.id, half, {
        charges: [
          {
            studentPaymentRequestId: seen.unpaid[0].studentPaymentRequestId,
            action: 'by_sessions',
          },
        ],
      }).expect(201);
      expect((await chargesOf(half))[0]).toMatchObject({
        finalAmount: 281_000,
        adjusted: true,
      });
      expect((await totals(jan))[0]).toBe(1);
      // Dữ liệu cũ không có ngày vào: để trống, không đoán.
      expect(
        await history.findOne({ studentId: oid(half) }).lean(),
      ).toMatchObject({ joinedAt: null });
    });

    it('rời lớp không còn nợ: thông báo mở màn học phí của em, không kèm khoản', async () => {
      const free = await makeClass();
      await leave(free.id, free.first).expect(201);
      const s = await threeMonths();
      await leave(s.id, s.hs, {
        charges: [s.c12, s.c1].map((studentPaymentRequestId) => ({
          studentPaymentRequestId,
          action: 'cancel',
        })),
      }).expect(201);
      for (const hs of [free.first, s.hs]) {
        expect(await notesOf(hs)).toMatchObject([
          { title: 'Đã rời lớp', link: `/(tabs)/payments?child=${hs}` },
        ]);
      }
    });

    it('dữ liệu sai: trả đúng mã, không ghi gì', async () => {
      const s = await threeMonths();
      const stranger = await person();
      const pick = (action: string, extra: Json = {}, id = s.c1) => ({
        charges: [{ studentPaymentRequestId: id, action, ...extra }],
      });
      for (const [body, status, code] of [
        [{ leftAt: '2027-01-14' }, 400, 'LEAVE_DATE_INVALID'],
        [{ leftAt: '2026-09-30' }, 400, 'LEAVE_DATE_INVALID'],
        [{ leftAt: '2026-02-31' }, 400, 'LEAVE_DATE_INVALID'],
        [{ leftAt: '13/01/2027' }, 400, 'VALIDATION_FAILED'],
        [{ leftAt: undefined }, 400, 'VALIDATION_FAILED'],
        [{ reason: 'khac' }, 400, 'VALIDATION_FAILED'],
        [{ reason: 'other' }, 400, 'VALIDATION_FAILED'],
        [{ reason: 'other', note: ' abc  ' }, 400, 'VALIDATION_FAILED'],
        [pick('by_sessions', {}, s.c2), 400, 'CHARGE_ACTION_INVALID'],
        [pick('by_sessions', {}, s.c12), 400, 'CHARGE_ACTION_INVALID'],
        [pick('keep', { expectedAmount: 1 }), 409, 'CHARGE_CHANGED'],
        [pick('keep', {}, String(new Types.ObjectId())), 409, 'CHARGE_CHANGED'],
      ] as Array<[Json, number, string]>) {
        const res = await leave(s.id, s.hs, body);
        expect([body, res.status, res.body.code]).toEqual([body, status, code]);
      }
      const out = await leave(s.id, stranger);
      expect([out.status, out.body.code]).toEqual([
        409,
        'STUDENT_NOT_IN_CLASS',
      ]);
      await call('get', `/classes/${s.id}/students/sai/leave-preview`).expect(
        404,
      );
      await call(
        'get',
        `/classes/${String(new Types.ObjectId())}/students/${s.hs}/leave-preview`,
      ).expect(404);
      expect((await brief(s.hs)).map((c) => c[2])).toEqual([
        'pending',
        'pending',
        'pending',
      ]);
    });

    it('rời rồi vào lại: khoản đã huỷ được tạo lại, khoản còn giữ thì không; buổi của lần học trước vẫn tính', async () => {
      const s = await threeMonths();
      await leave(s.id, s.hs).expect(201);
      await jump('2027-01-25T10:00:00+07:00');
      const { body } = await call('post', `/classes/${s.id}/students`, {
        studentId: s.hs,
      }).expect(201);
      expect(body.feeResult).toEqual({ createdCount: 1, total: FEE });
      expect((await brief(s.hs)).map((c) => c[2]).sort()).toEqual([
        'cancelled',
        'pending',
        'pending',
        'pending',
      ]);
      expect((await totals(s.feb))[0]).toBe(1);
      const again = await preview(s.id, s.hs);
      expect(again.unpaid[0]).toMatchObject({
        heldSessions: 10,
        defaultAction: 'keep',
      });
      expect(again.unpaid[1]).toMatchObject({
        heldSessions: 3,
        defaultAction: 'keep',
      });
      await jump('2027-01-27T10:00:00+07:00');
      expect((await preview(s.id, s.hs)).unpaid[1].heldSessions).toBe(4); // thêm 26/01
      await leave(s.id, s.hs, { leftAt: '2027-01-27' }).expect(201);
      expect(
        await history.countDocuments({ studentId: oid(s.hs), done: true }),
      ).toBe(2);
    });
  });

  describe('chuyển lớp được duyệt', () => {
    const setup = async () => {
      const from = await threeMonths();
      const to = await makeClass({
        schedule: [{ dayOfWeek: 6, startTime: '08:00', endTime: '09:30' }],
        midTermFeePolicy: 'by_remaining_sessions',
      });
      // Thứ 7 tháng 1: 02, 09, 16, 23, 30. Còn 3 trên 5 buổi.
      await bill(to.id, '2027-01', '2027-01-25');
      const parent = await person({ role: 'parent', childrenIds: [from.hs] });
      const { body } = await call('post', '/admin/class-transfer-requests', {
        studentId: from.hs,
        fromClassId: from.id,
        toClassId: to.id,
        reason: 'x',
      }).expect(201);
      const approve = () =>
        call('post', `/admin/class-transfer-requests/${body._id}/approve`);
      const done = async () => {
        expect(await members(from.id)).toEqual([]);
        expect(await members(to.id)).toContain(from.hs);
        const all = await chargesOf(from.hs);
        const of = (classId: string) =>
          all
            .filter((c) => String(c.classId) === classId)
            .map((c) => [c.finalAmount, c.status]);
        expect(of(from.id)).toEqual([
          [FEE, 'pending'],
          [FEE, 'pending'],
          [FEE, 'cancelled'],
        ]);
        expect(of(to.id)).toEqual([[900_000, 'pending']]);
        expect(
          await history.find({ studentId: oid(from.hs) }).lean(),
        ).toMatchObject([{ done: true, reason: 'other', by: oid(adminId) }]);
        expect((await notesOf(parent)).map((n) => n.title).sort()).toEqual([
          'Có khoản học phí mới',
          'Đã rời lớp',
        ]);
      };
      return { from, to, hs: from.hs, approve, done, requestId: body._id };
    };
    const spyPull = () =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      jest.spyOn(app.get(ClassesService) as any, 'pullStudent');

    it('lớp cũ theo mặc định khi rời, lớp mới theo cách tính khi vào', async () => {
      const s = await setup();
      await s.approve().expect(201);
      await s.done();
    });

    it('lỗi khi gỡ khỏi lớp cũ: tự khôi phục như chưa chuyển, duyệt lại thì xong', async () => {
      const s = await setup();
      const spy = spyPull().mockRejectedValueOnce(new Error('mất kết nối'));
      await s.approve().expect(500);
      spy.mockRestore();
      expect(await members(s.from.id)).toEqual([s.hs]);
      expect(await members(s.to.id)).toEqual([s.to.first]);
      expect((await brief(s.hs)).map((c) => c[2])).toEqual([
        'pending',
        'pending',
        'pending',
      ]);
      expect((await totals(s.from.feb))[0]).toBe(1);
      await s.approve().expect(201);
      await s.done();
    });

    it('lỗi khi tạo khoản ở lớp mới: duyệt lại làm nốt, không rời hay thu hai lần', async () => {
      const s = await setup();
      const spy = jest
        .spyOn(charges, 'insertMany')
        .mockRejectedValueOnce(new Error('mất kết nối'));
      await s.approve().expect(500);
      spy.mockRestore();
      await s.approve().expect(201);
      await s.done();
    });

    it('hai admin duyệt cùng lúc: kết quả như duyệt một lần', async () => {
      const s = await setup();
      const results = await Promise.all([s.approve(), s.approve()]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      await s.done();
    });

    it('dừng giữa chừng rồi bị từ chối: khoản đã kịp tạo ở lớp mới bị huỷ', async () => {
      const s = await setup();
      spyPull().mockImplementationOnce(() => new Promise(() => undefined));
      await s
        .approve()
        .timeout(700)
        .catch(() => undefined);
      jest.restoreAllMocks();
      cancelLink = jest
        .spyOn(PayosGateway.prototype, 'cancelPaymentLink')
        .mockImplementation(async () => undefined);
      expect(await members(s.to.id)).toContain(s.hs);
      // Một thao tác khác ở lớp mới làm nốt bước tạo khoản.
      await call('post', `/classes/${s.to.id}/students`, {
        studentId: s.hs,
      }).expect(201);
      const approvals = app.get<Model<Json>>(getModelToken('ApprovalRequest'));
      await approvals.updateOne({ _id: s.requestId }, { status: 'pending' });
      await call(
        'post',
        `/admin/class-transfer-requests/${s.requestId}/reject`,
        {
          reason: 'Lớp đầy',
        },
      ).expect(201);
      expect(await members(s.to.id)).toEqual([s.to.first]);
      const mine = (await chargesOf(s.hs)).filter(
        (c) => String(c.classId) === s.to.id,
      );
      expect(mine.map((c) => c.status)).toEqual(['cancelled']);
      expect(await members(s.from.id)).toEqual([s.hs]);
    });
  });
});
