import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import {
  Payment,
  PaymentDocument,
} from '../src/payments/schemas/payment.schema';
import { PayosGateway } from '../src/payments/gateways/payos.gateway';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import {
  ClassPaymentRequest,
  ClassPaymentRequestDocument,
  ClassPaymentRequestStatus,
} from '../src/payment-requests/schemas/class-payment-request.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestDocument,
} from '../src/payment-requests/schemas/student-payment-request.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * PATCH /payment-requests/class/:id/exception/reject nhận body qua RejectExceptionDto:
 * trường thừa và lý do quá 500 ký tự bị 400, lý do được bỏ khoảng trắng hai đầu.
 * Từ chối là huỷ khoản thu: huỷ cả khoản quá hạn, đóng giao dịch và link PayOS đang mở.
 */
describe('Payment requests: từ chối ngoại lệ (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let classReqs: Model<ClassPaymentRequestDocument>;
  let studentReqs: Model<StudentPaymentRequestDocument>;
  let payments: Model<PaymentDocument>;
  let cancelLink: jest.SpyInstance;
  const uid: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const PASSWORD = 'Test123!';
  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const reject = (id: string, who = 'admin') =>
    http().patch(`/payment-requests/class/${id}/exception/reject`).set(as(who));

  /** Yêu cầu lớp đang chờ duyệt ngoại lệ, kèm 1 yêu cầu học phí của HS đang chờ. */
  const pendingException = async () => {
    const classId = new Types.ObjectId();
    const classReq = await classReqs.create({
      classId,
      title: 'Học phí tháng 1',
      amount: 1_000_000,
      createdBy: new Types.ObjectId(),
      className: 'Toán 9A',
      status: ClassPaymentRequestStatus.PENDING_EXCEPTION,
      financialSnapshot: { riskLevel: 'red', isCapExceeded: true },
    });
    await studentReqs.create({
      classPaymentRequestId: classReq._id,
      classId,
      studentId: new Types.ObjectId(),
      studentName: 'HS A',
      className: 'Toán 9A',
      title: 'Học phí tháng 1',
      baseAmount: 1_000_000,
      finalAmount: 1_000_000,
    });
    return classReq._id.toString();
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
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    classReqs = app.get(getModelToken(ClassPaymentRequest.name));
    studentReqs = app.get(getModelToken(StudentPaymentRequest.name));
    payments = app.get(getModelToken(Payment.name));
    cancelLink = jest
      .spyOn(PayosGateway.prototype, 'cancelPaymentLink')
      .mockImplementation(async () => undefined);

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    for (const [key, role] of [
      ['admin', UserRole.Admin],
      ['admin2', UserRole.Admin],
      ['teacher', UserRole.Teacher],
      ['hs', UserRole.Student],
    ] as const) {
      const user = await users.create({
        name: key,
        email: `${key}@pr-exception.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
      });
      uid[key] = user._id.toString();
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@pr-exception.test`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('gửi trường thừa => 400, yêu cầu vẫn chờ ngoại lệ', async () => {
    const id = await pendingException();
    await reject(id).send({ reason: 'x', status: 'active' }).expect(400);
    const doc = await classReqs.findById(id).lean().exec();
    expect(doc?.status).toBe(ClassPaymentRequestStatus.PENDING_EXCEPTION);
  });

  it('lý do quá 500 ký tự => 400', async () => {
    const id = await pendingException();
    await reject(id).send({ reason: 'a'.repeat(501) }).expect(400);
  });

  it('lý do không phải chuỗi => 400', async () => {
    const id = await pendingException();
    await reject(id).send({ reason: 123 }).expect(400);
  });

  it('từ chối kèm lý do: huỷ yêu cầu lớp và yêu cầu HS đang chờ, lưu lý do đã bỏ khoảng trắng', async () => {
    const id = await pendingException();
    const res = await reject(id).send({ reason: '  Vượt trần giảm giá  ' }).expect(200);
    expect(res.body.status).toBe(ClassPaymentRequestStatus.CANCELLED);
    expect(res.body.financialSnapshot.exceptionRejectedReason).toBe('Vượt trần giảm giá');
    const pendingLeft = await studentReqs.countDocuments({
      classPaymentRequestId: new Types.ObjectId(id),
      status: 'pending',
    });
    expect(pendingLeft).toBe(0);
  });

  it('không gửi body hoặc lý do chỉ có khoảng trắng: vẫn từ chối được, không lưu lý do', async () => {
    const a = await pendingException();
    const r1 = await reject(a).expect(200);
    expect(r1.body.status).toBe(ClassPaymentRequestStatus.CANCELLED);
    expect(r1.body.financialSnapshot.exceptionRejectedReason ?? null).toBeNull();

    const b = await pendingException();
    const r2 = await reject(b).send({ reason: '   ' }).expect(200);
    expect(r2.body.financialSnapshot.exceptionRejectedReason ?? null).toBeNull();
  });

  it.each([
    ['patch', '/payment-requests/class/abc/exception/reject'],
    ['patch', '/payment-requests/class/abc/exception/approve'],
    ['delete', '/payment-requests/class/abc'],
    ['get', '/payment-requests/class/abc/students'],
    ['get', '/payment-requests/abc'],
  ] as const)('id sai định dạng: %s %s => 404 NOT_FOUND (không phải 500)', async (method, path) => {
    const res = await http()[method](path).set(as('admin')).expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });

  it('POST /payment-requests/class: classId sai định dạng => 400 (không phải 500)', async () => {
    const res = await http()
      .post('/payment-requests/class')
      .set(as('admin'))
      .send({ classId: 'abc', title: 'Học phí', amount: 100_000 })
      .expect(400);
    expect(JSON.stringify(res.body.message)).toContain('classId');
  });

  it('POST /payment-requests/class: classId đúng định dạng nhưng không có lớp => 404', async () => {
    await http()
      .post('/payment-requests/class')
      .set(as('admin'))
      .send({ classId: new Types.ObjectId().toString(), title: 'Học phí', amount: 100_000 })
      .expect(404);
  });

  it('id đúng định dạng nhưng không có => 404', async () => {
    await reject(new Types.ObjectId().toString()).expect(404);
  });

  it('GV không gọi được (403)', async () => {
    const id = await pendingException();
    await reject(id, 'teacher').send({}).expect(403);
  });

  describe('từ chối là huỷ khoản thu', () => {
    const approve = (id: string, who = 'admin') =>
      http().patch(`/payment-requests/class/${id}/exception/approve`).set(as(who));
    const cancel = (id: string) =>
      http()
        .delete(`/payment-requests/class/${id}`)
        .set(as('admin'))
        .send({ reason: 'Huỷ nốt khoản còn sót' });
    let seq = 1767100000000000;

    /** Khoản chờ duyệt có HS chưa trả, HS quá hạn (tài khoản hs) và HS đã trả. */
    const seed = async (extra: Partial<ClassPaymentRequest> = {}) => {
      const classId = new Types.ObjectId();
      const cls = await classReqs.create({
        classId,
        title: 'Học phí tháng 1',
        amount: 1_000_000,
        createdBy: new Types.ObjectId(),
        className: 'Toán 9A',
        status: ClassPaymentRequestStatus.PENDING_EXCEPTION,
        periodKey: '2026-01',
        activePeriodKey: '2026-01',
        financialSnapshot: { riskLevel: 'red', isCapExceeded: true },
        ...extra,
      });
      const [pending, overdue, paid] = await studentReqs.create(
        ['pending', 'overdue', 'paid'].map((status) => ({
          classPaymentRequestId: cls._id,
          classId,
          studentId: status === 'overdue' ? uid.hs : new Types.ObjectId(),
          studentName: status,
          className: 'Toán 9A',
          title: 'Học phí tháng 1',
          baseAmount: 1_000_000,
          finalAmount: 1_000_000,
          status,
        })),
      );
      return { id: cls._id.toString(), pending, overdue, paid };
    };
    /** [khoản của lớp, HS chưa trả, HS quá hạn, HS đã trả] */
    const statuses = async (s: Awaited<ReturnType<typeof seed>>) => [
      (await classReqs.findById(s.id).lean())!.status,
      ...(await Promise.all(
        [s.pending, s.overdue, s.paid].map(
          async (r) => (await studentReqs.findById(r._id).lean())!.status,
        ),
      )),
    ];
    const CANCELLED = ['cancelled', 'cancelled', 'cancelled', 'paid'];
    const owed = async () =>
      (await http().get('/payment-requests/my').set(as('hs')).expect(200)).body as unknown[];

    beforeEach(async () => {
      cancelLink.mockClear();
      await Promise.all([
        classReqs.deleteMany({}),
        studentReqs.deleteMany({}),
        payments.deleteMany({}),
      ]);
    });

    it('khoản quá hạn cũng bị huỷ, HS không còn thấy nợ; khoản đã đóng giữ nguyên', async () => {
      const s = await seed();
      // FIN-13: khoản chờ duyệt không hiện với học sinh, trước cũng như sau khi từ chối.
      expect(await owed()).toEqual([]);
      const res = await reject(s.id).send({ reason: 'Vượt trần giảm giá' }).expect(200);
      expect(await statuses(s)).toEqual(CANCELLED);
      expect(await owed()).toEqual([]);

      const audit = { cancelReason: 'Vượt trần giảm giá', cancelledBy: uid.admin };
      expect(res.body).toMatchObject({
        _id: s.id,
        status: 'cancelled',
        ...audit,
        financialSnapshot: {
          riskLevel: 'red',
          exceptionRejectedReason: 'Vượt trần giảm giá',
          exceptionRejectedBy: uid.admin,
          exceptionRejectedAt: expect.any(String),
        },
      });
      const overdue = await studentReqs.findById(s.overdue._id).lean();
      expect(overdue!.cancelReason).toBe(audit.cancelReason);
      expect(String(overdue!.cancelledBy)).toBe(uid.admin);
      expect(overdue!.cancelledAt).toBeTruthy();
      expect((await studentReqs.findById(s.paid._id).lean())!.cancelReason).toBeUndefined();
      // Kỳ thu được giải phóng để tạo lại.
      const cls = await classReqs.findById(s.id).lean();
      expect([cls!.periodKey, cls!.activePeriodKey]).toEqual(['2026-01', undefined]);
    });

    it('không nhập lý do: ghi lý do mặc định cho lớp và HS', async () => {
      const s = await seed();
      const res = await reject(s.id).expect(200);
      expect(res.body.cancelReason).toBe('Từ chối ngoại lệ học bổng');
      const pending = await studentReqs.findById(s.pending._id).lean();
      expect(pending!.cancelReason).toBe('Từ chối ngoại lệ học bổng');
    });

    it('link PayOS và yêu cầu tiền mặt đang mở bị đóng', async () => {
      const s = await seed();
      const orderCode = ++seq;
      const base = {
        paidBy: new Types.ObjectId(),
        studentId: new Types.ObjectId(),
        amount: 1_000_000,
      };
      const [payos, cash, done] = await payments.create([
        {
          ...base,
          requestIds: [s.pending._id],
          method: 'PAYOS',
          status: 'pending',
          vnpTxnRef: `PAYOS_${orderCode}`,
        },
        { ...base, requestIds: [s.overdue._id], method: 'CASH', status: 'pending_cash' },
        { ...base, requestIds: [s.paid._id], method: 'CASH', status: 'success' },
      ]);
      await reject(s.id).send({ reason: 'Vượt trần giảm giá' }).expect(200);
      expect(cancelLink).toHaveBeenCalledTimes(1);
      expect(cancelLink).toHaveBeenCalledWith(orderCode, expect.any(String));
      for (const p of [payos, cash]) {
        expect(await payments.findById(p._id).lean()).toMatchObject({
          status: 'cancelled',
          failReason: 'Khoản thu bị huỷ: Vượt trần giảm giá',
        });
      }
      expect((await payments.findById(done._id).lean())!.status).toBe('success');
    });

    it('hai admin cùng từ chối: một người thắng, người kia nhận 400 nói rõ', async () => {
      for (let i = 0; i < 5; i++) {
        const s = await seed();
        const all = await Promise.all([
          reject(s.id).send({ reason: 'Lý do một' }),
          reject(s.id, 'admin2').send({ reason: 'Lý do hai' }),
        ]);
        const won = all.filter((r) => r.status === 200);
        const lost = all.filter((r) => r.status === 400);
        expect([won.length, lost.length]).toEqual([1, 1]);
        expect(lost[0].body.message).toBe(
          'Ngoại lệ của khoản thu này đã bị từ chối trước đó. Hãy tải lại danh sách.',
        );
        expect(await statuses(s)).toEqual(CANCELLED);
        // Lý do ở lớp và ở từng HS đều là của người thắng.
        const reasons = await studentReqs.distinct('cancelReason', {
          classPaymentRequestId: new Types.ObjectId(s.id),
          status: 'cancelled',
        });
        expect(reasons).toEqual([won[0].body.cancelReason]);
      }
    });

    it('một người duyệt, một người từ chối cùng lúc: dữ liệu theo đúng người thắng', async () => {
      for (let i = 0; i < 8; i++) {
        const s = await seed();
        const calls = [() => approve(s.id), () => reject(s.id, 'admin2').send({})];
        if (i % 2) calls.reverse();
        const all = await Promise.all(calls.map((call) => call()));
        const [approved, rejected] = i % 2 ? [all[1], all[0]] : all;
        expect([approved.status, rejected.status].sort()).toEqual([200, 400]);
        if (approved.status === 200) {
          expect(await statuses(s)).toEqual(['active', 'pending', 'overdue', 'paid']);
          expect(rejected.body.message).toContain('đã được duyệt trước đó');
        } else {
          expect(await statuses(s)).toEqual(CANCELLED);
          expect(approved.body.message).toContain('đã bị từ chối trước đó');
        }
        const snapshot = (await classReqs.findById(s.id).lean())!.financialSnapshot!;
        expect(!!snapshot.exceptionApprovedAt).toBe(approved.status === 200);
        expect(!!snapshot.exceptionRejectedAt).toBe(rejected.status === 200);
      }
    });

    it('duyệt: khoản hoạt động lại, lưu người duyệt; bấm lần nữa hoặc từ chối sau đó => 400', async () => {
      const s = await seed();
      const res = await approve(s.id).expect(200);
      expect(res.body).toMatchObject({
        status: 'active',
        activePeriodKey: '2026-01',
        financialSnapshot: {
          riskLevel: 'red',
          exceptionApprovedBy: uid.admin,
          exceptionApprovedAt: expect.any(String),
        },
      });
      for (const call of [approve(s.id), reject(s.id)]) {
        expect((await call.expect(400)).body.message).toContain('đã được duyệt trước đó');
      }
      expect(await statuses(s)).toEqual(['active', 'pending', 'overdue', 'paid']);
    });

    it('khoản đã huỷ hoặc đang hoạt động thì không duyệt, không từ chối được', async () => {
      const off = await seed();
      await cancel(off.id).expect(200);
      expect((await approve(off.id).expect(400)).body.message).toContain('đã bị huỷ');
      const active = await seed({ status: ClassPaymentRequestStatus.ACTIVE });
      expect((await reject(active.id).expect(400)).body.message).toBe(
        'Yêu cầu không ở trạng thái chờ ngoại lệ',
      );
      expect(await statuses(active)).toEqual(['active', 'pending', 'overdue', 'paid']);
    });

    it('khoản không có ảnh chụp tài chính: vẫn duyệt và từ chối được', async () => {
      const a = await seed({ financialSnapshot: undefined });
      await approve(a.id).expect(200);
      const b = await seed({ financialSnapshot: undefined });
      await reject(b.id).expect(200);
      expect(await statuses(b)).toEqual(CANCELLED);
    });

    it('lỗi giữa chừng: khoản của lớp đã huỷ, chạy lại việc huỷ thì dọn nốt theo lý do cũ', async () => {
      const s = await seed();
      const broken = jest
        .spyOn(studentReqs, 'updateMany')
        .mockImplementationOnce((() => Promise.reject(new Error('mất kết nối'))) as never);
      await reject(s.id).send({ reason: 'Vượt trần giảm giá' }).expect(500);
      broken.mockRestore();
      expect(await statuses(s)).toEqual(['cancelled', 'pending', 'overdue', 'paid']);
      await cancel(s.id).expect(200);
      expect(await statuses(s)).toEqual(CANCELLED);
      const overdue = await studentReqs.findById(s.overdue._id).lean();
      expect(overdue!.cancelReason).toBe('Vượt trần giảm giá');
    });

    it('khoản quá hạn sót lại từ lần từ chối trước bản sửa: chạy lại việc huỷ thì dọn được', async () => {
      const s = await seed({ status: ClassPaymentRequestStatus.CANCELLED });
      await cancel(s.id).expect(200);
      expect(await statuses(s)).toEqual(CANCELLED);
      expect(await owed()).toEqual([]);
    });

    it.each(['PAYOS', 'CASH'])('đang chờ duyệt thì HS không tạo được thanh toán %s', async (method) => {
      const s = await seed();
      const res = await http()
        .post('/payments/create')
        .set(as('hs'))
        .send({ requestIds: [s.overdue._id.toString()], method })
        .expect(400);
      expect(res.body.message).toContain('đang chờ duyệt ngoại lệ');
      expect(await payments.countDocuments()).toBe(0);
    });
  });
});
