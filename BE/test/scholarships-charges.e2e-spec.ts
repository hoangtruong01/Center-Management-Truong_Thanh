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
import { Notification } from '../src/notifications/schemas/notification.schema';
import { PaymentsService } from '../src/payments/payments.service';
import { ClassPaymentRequest } from '../src/payment-requests/schemas/class-payment-request.schema';
import { StudentPaymentRequest } from '../src/payment-requests/schemas/student-payment-request.schema';
import { PayosGateway } from '../src/payments/gateways/payos.gateway';
import { Payment } from '../src/payments/schemas/payment.schema';
import { addMonths } from '../src/scholarships/scholarship-rules';
import { User } from '../src/users/schemas/user.schema';
import { vnMonthKey } from '../src/utils/vn-time';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

const FEE = 1_000_000;
const NOW = vnMonthKey(new Date());
const NEXT = addMonths(NOW, 1);
const TYPE = '5c0000000000000000000001';

/** FIN-13 bản vá 2: học bổng vào khoản thu, tính lại khoản chưa đóng, khoản vượt trần. */
describe('Học bổng trong khoản thu (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<User>;
  let classes: Model<ClassEntity>;
  let classReqs: Model<ClassPaymentRequest>;
  let charges: Model<StudentPaymentRequest>;
  let payments: Model<Payment>;
  let notes: Model<Notification>;
  let cancelLink: jest.SpyInstance;
  let passwordHash: string;
  const tokens: Record<string, string> = {};
  let seq = 0;

  const call = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
    who = 'admin',
  ) => {
    const agent = request(app.getHttpServer());
    return agent[method](path)
      .set('Authorization', `Bearer ${tokens[who]}`)
      .send(body);
  };
  const get = async (path: string, who = 'admin') =>
    (await call('get', path, undefined, who).expect(200)).body;

  const person = async (extra: Partial<User> = {}): Promise<string> => {
    const n = ++seq;
    const user = await users.create({
      name: `Người ${n}`,
      email: `u${n}@hbkt.test`,
      passwordHash,
      role: 'student',
      status: 'active',
      ...extra,
    });
    const id = String(user._id);
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: user.email, password: 'Test123!' })
      .expect(201);
    tokens[id] = res.body.accessToken;
    return id;
  };
  /** Lớp có các em này, cộng thêm em không học bổng để không vượt trần 40%. */
  const classOf = async (ids: string[], fillers = 4) => {
    const extra = await users.create(
      Array.from({ length: fillers }, () => {
        const n = ++seq;
        return {
          name: `Bạn ${n}`,
          email: `u${n}@hbkt.test`,
          passwordHash,
          role: 'student' as User['role'],
          status: 'active' as User['status'],
        };
      }),
    );
    const cls = await classes.create({
      name: `Lớp ${++seq}`,
      subject: 'Toán',
      fee: FEE,
      teacherId: new Types.ObjectId(),
      studentIds: [
        ...ids.map((id) => new Types.ObjectId(id)),
        ...extra.map((u) => u._id),
      ],
      status: 'active',
    });
    return { _id: String(cls._id), name: cls.name };
  };
  const bill = async (classId: string, extra: Json = {}): Promise<Json> =>
    (
      await call('post', '/payment-requests/class', {
        classId,
        title: 'Học phí',
        periodKey: NOW,
        ...extra,
      }).expect(201)
    ).body.classRequest;
  const chargeOf = async (classRequest: Json, studentId: string) =>
    (await charges
      .findOne({
        classPaymentRequestId: new Types.ObjectId(String(classRequest._id)),
        studentId: new Types.ObjectId(studentId),
      })
      .lean())!;
  const grant = async (studentId: string, extra: Json = {}): Promise<Json> =>
    (
      await call('post', '/scholarships', {
        studentId,
        typeId: TYPE,
        mode: 'percent',
        value: 50,
        fromPeriod: NOW,
        toPeriod: null,
        reason: 'Con cô Lan',
        ...extra,
      }).expect(201)
    ).body;
  const openPayment = (studentId: string, chargeId: unknown, amount: number) =>
    payments.create({
      requestIds: [chargeId],
      paidBy: new Types.ObjectId(studentId),
      studentId: new Types.ObjectId(studentId),
      amount,
      method: 'PAYOS',
      status: 'pending',
      vnpTxnRef: `PAYOS_${1767200000000000 + ++seq}`,
    } as Partial<Payment>);
  const notesOf = async (id: string) =>
    (await notes.find({ userId: new Types.ObjectId(id) }).lean()).map(
      (n) => `${n.title}. ${n.body}`,
    );

  beforeAll(async () => {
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
    passwordHash = await bcrypt.hash('Test123!', 4);
    tokens.admin = tokens[await person({ role: 'admin' as User['role'] })];
  }, 60000);

  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
    await mongo?.stop();
  });

  describe('tạo khoản thu', () => {
    it('học bổng kiểu cũ trên hồ sơ chưa chuyển vẫn giảm đúng như trước', async () => {
      const hs = await person({
        hasScholarship: true,
        scholarshipPercent: 33,
        scholarshipType: 'poor_family' as User['scholarshipType'],
      });
      const off = await person({
        hasScholarship: false,
        scholarshipPercent: 50,
      });
      const cls = await classOf([hs, off]);
      for (const periodKey of [NOW, '2020-01', 'HK1-2027']) {
        const req = await bill(cls._id, { periodKey, amount: 999_999 });
        expect(await chargeOf(req, hs)).toMatchObject({
          scholarshipPercent: 33,
          scholarshipType: 'poor_family',
          discountAmount: 329_999,
          finalAmount: 670_000,
        });
        expect(await chargeOf(req, off)).toMatchObject({
          discountAmount: 0,
          finalAmount: 999_999,
        });
      }
    });

    it('giảm theo kỳ của khoản thu, hết hạn thì thu đủ; tính cho từng lớp', async () => {
      const hs = await person();
      await grant(hs, { fromPeriod: NOW, toPeriod: NEXT });
      const [a, b] = [await classOf([hs]), await classOf([hs])];
      const amountIn = async (classId: string, periodKey: string) =>
        (await chargeOf(await bill(classId, { periodKey }), hs)).finalAmount;
      expect(await amountIn(a._id, addMonths(NOW, -1))).toBe(FEE);
      expect(await amountIn(a._id, NOW)).toBe(FEE / 2);
      expect(await amountIn(a._id, NEXT)).toBe(FEE / 2);
      expect(await amountIn(a._id, addMonths(NOW, 2))).toBe(FEE);
      expect(await amountIn(b._id, NOW)).toBe(FEE / 2);
    });

    it('kỳ tự đặt thì tính theo tháng của hạn nộp', async () => {
      const hs = await person();
      await grant(hs, { fromPeriod: NEXT });
      const cls = await classOf([hs]);
      const due = (period: string, periodKey: string) =>
        bill(cls._id, { periodKey, dueDate: `${period}-15T00:00:00.000Z` });
      expect((await chargeOf(await due(NOW, 'Khoá A'), hs)).finalAmount).toBe(
        FEE,
      );
      expect((await chargeOf(await due(NEXT, 'Khoá B'), hs)).finalAmount).toBe(
        FEE / 2,
      );
    });

    it('giảm bằng số tiền: không vượt học phí của lớp', async () => {
      const hs = await person();
      await grant(hs, { mode: 'amount', value: 300_000 });
      const cls = await classOf([hs]);
      const charge = await chargeOf(await bill(cls._id), hs);
      expect(charge).toMatchObject({
        scholarshipMode: 'amount',
        scholarshipPercent: 0,
        scholarshipTypeName: 'Con giáo viên',
        discountAmount: 300_000,
        finalAmount: 700_000,
      });
      const small = await bill(cls._id, { periodKey: NEXT, amount: 200_000 });
      expect(await chargeOf(small, hs)).toMatchObject({
        discountAmount: 200_000,
        finalAmount: 0,
        status: 'paid',
      });
    });
  });

  describe('applyToUnpaid', () => {
    it('không chọn thì khoản đã tạo giữ nguyên', async () => {
      const hs = await person();
      const req = await bill((await classOf([hs]))._id);
      expect((await grant(hs)).unpaid).toBeNull();
      expect((await chargeOf(req, hs)).finalAmount).toBe(FEE);
    });

    it('cấp: đổi khoản chưa đóng trong thời hạn, giữ khoản đã đóng và kỳ khác, huỷ link cũ, báo gia đình', async () => {
      const hs = await person();
      const parent = await person({
        role: 'parent' as User['role'],
        childrenIds: [hs],
      } as Partial<User>);
      const cls = await classOf([hs]);
      const past = await bill(cls._id, { periodKey: addMonths(NOW, -1) });
      const now = await bill(cls._id);
      const paid = await bill(cls._id, { periodKey: NEXT });
      await charges.updateOne(
        { _id: (await chargeOf(paid, hs))._id },
        { status: 'paid', paidAt: new Date(), paymentId: new Types.ObjectId() },
      );
      const open = await openPayment(hs, (await chargeOf(now, hs))._id, FEE);
      cancelLink.mockClear();

      const { unpaid } = await grant(hs, { applyToUnpaid: true });
      expect(unpaid).toEqual({
        updated: 1,
        cancelledPayments: 1,
        discountTotal: FEE / 2,
        capExceededClasses: [],
        keptAdjusted: 0,
      });
      expect((await chargeOf(past, hs)).finalAmount).toBe(FEE);
      expect(await chargeOf(now, hs)).toMatchObject({
        finalAmount: FEE / 2,
        scholarshipPercent: 50,
        status: 'pending',
      });
      expect(await chargeOf(paid, hs)).toMatchObject({
        finalAmount: FEE,
        status: 'paid',
      });
      expect(cancelLink).toHaveBeenCalledTimes(1);
      const closed = (await payments.findById(open._id).lean())!;
      expect(closed).toMatchObject({
        status: 'cancelled',
        failReason: 'Học phí vừa được tính lại',
      });
      expect(
        (await classReqs.findById(now._id).lean())!.financialSnapshot,
      ).toMatchObject({ scholarshipDiscountTotal: FEE / 2 });
      for (const id of [hs, parent]) {
        const text = (await notesOf(id)).join('\n');
        expect(text).toContain('1.000.000đ thành 500.000đ');
        expect(text).not.toMatch(/Con cô Lan|Con giáo viên/);
      }
    });

    it('sửa mức, rồi gửi lại y nguyên để chạy lại: lần hai không đổi thêm gì', async () => {
      const hs = await person();
      const { scholarship } = await grant(hs);
      const req = await bill((await classOf([hs]))._id);
      const change = {
        value: 20,
        reason: 'Giảm mức hỗ trợ',
        applyToUnpaid: true,
      };
      const patch = async () =>
        (
          await call(
            'patch',
            `/scholarships/${scholarship._id}`,
            change,
          ).expect(200)
        ).body.unpaid;
      expect(await patch()).toMatchObject({
        updated: 1,
        discountTotal: 200_000,
      });
      expect((await chargeOf(req, hs)).finalAmount).toBe(800_000);
      expect(await patch()).toMatchObject({ updated: 0, cancelledPayments: 0 });
    });

    it('chỉ đổi kỳ của học bổng vừa cấp: kỳ của học bổng cũ mà admin không chọn tính lại thì giữ nguyên', async () => {
      const hs = await person();
      const cls = await classOf([hs]);
      const now = await bill(cls._id);
      const next = await bill(cls._id, { periodKey: NEXT });
      const old = (await grant(hs)).scholarship;
      const { unpaid } = await grant(hs, {
        value: 30,
        fromPeriod: NEXT,
        replaceId: old._id,
        applyToUnpaid: true,
      });
      expect(unpaid.updated).toBe(1);
      expect((await chargeOf(now, hs)).finalAmount).toBe(FEE);
      expect((await chargeOf(next, hs)).finalAmount).toBe(700_000);
    });

    it('dừng: khoản chưa đóng từ kỳ này thu đủ, kỳ trước giữ mức cũ', async () => {
      const hs = await person();
      const { scholarship } = await grant(hs, {
        fromPeriod: addMonths(NOW, -1),
      });
      const cls = await classOf([hs]);
      const past = await bill(cls._id, { periodKey: addMonths(NOW, -1) });
      const now = await bill(cls._id);
      const res = await call('post', `/scholarships/${scholarship._id}/stop`, {
        reason: 'Hết điều kiện',
        applyToUnpaid: true,
      }).expect(200);
      expect(res.body).toMatchObject({
        current: null,
        unpaid: { updated: 1, discountTotal: 0 },
      });
      expect((await chargeOf(past, hs)).finalAmount).toBe(FEE / 2);
      const charge = await chargeOf(now, hs);
      expect(charge).toMatchObject({
        finalAmount: FEE,
        discountAmount: 0,
        scholarshipPercent: 0,
      });
      expect(charge.scholarshipId).toBeUndefined();
    });

    it('dừng học bổng sắp tới: trả học bổng cũ còn hiệu lực và kỳ cuối của nó', async () => {
      const hs = await person();
      const old = (await grant(hs)).scholarship;
      const next = (
        await grant(hs, {
          value: 70,
          fromPeriod: addMonths(NOW, 2),
          replaceId: old._id,
        })
      ).scholarship;
      const res = await call('post', `/scholarships/${next._id}/stop`, {
        reason: 'Cấp nhầm rồi',
      }).expect(200);
      expect(res.body.scholarship.status).toBe('stopped');
      expect(res.body.current).toMatchObject({
        _id: old._id,
        status: 'active',
        lastPeriod: NEXT,
      });
    });

    it('học bổng kiểu cũ: dừng có tính lại thì khoản chưa đóng thu đủ', async () => {
      const hs = await person({ hasScholarship: true, scholarshipPercent: 40 });
      const req = await bill((await classOf([hs]))._id);
      await call('post', `/scholarships/${hs}/stop`, {
        reason: 'Hết điều kiện',
        applyToUnpaid: true,
      }).expect(200);
      expect((await chargeOf(req, hs)).finalAmount).toBe(FEE);
      const next = await bill((await classOf([hs]))._id);
      expect((await chargeOf(next, hs)).finalAmount).toBe(FEE);
    });

    describe('máy chủ lỗi lúc tính lại sau lệnh dừng', () => {
      const STOP = { reason: 'Hết điều kiện', applyToUnpaid: true };
      const setup = async () => {
        const hs = await person();
        const { scholarship } = await grant(hs);
        const req = await bill((await classOf([hs]))._id);
        const stop = (body: Json = STOP) =>
          call('post', `/scholarships/${scholarship._id}/stop`, body);
        const detail = () => get(`/scholarships/${scholarship._id}`);
        return { hs, req, stop, detail };
      };

      it('lỗi trước khi đổi khoản nào: gửi lại thì tính tiếp, lần sau nữa là 409', async () => {
        const { hs, req, stop, detail } = await setup();
        const spy = jest
          .spyOn(app.get(PaymentsService), 'repriceUnpaid')
          .mockRejectedValueOnce(new Error('mất kết nối'));
        await stop().expect(500);
        spy.mockRestore();
        expect(await detail()).toMatchObject({
          status: 'stopped',
          unpaidPending: true,
        });
        expect((await chargeOf(req, hs)).finalAmount).toBe(FEE / 2);
        // Không chọn tính lại thì vẫn là dừng hai lần.
        await stop({ reason: 'Hết điều kiện' }).expect(409);

        const { body } = await stop().expect(200);
        expect(body).toMatchObject({
          current: null,
          scholarship: { status: 'stopped', unpaidPending: false },
          unpaid: { updated: 1, discountTotal: 0 },
        });
        expect((await chargeOf(req, hs)).finalAmount).toBe(FEE);
        expect((await stop().expect(409)).body.code).toBe(
          'SCHOLARSHIP_STOPPED',
        );
        const { history, unpaidPending } = await detail();
        expect(unpaidPending).toBe(false);
        expect(history.map((h: Json) => h.action)).toEqual(['grant', 'stop']);
      });

      it('lỗi sau khi đã đổi khoản, trước khi huỷ link: gửi lại thì huỷ nốt link, không tính hai lần', async () => {
        const { hs, req, stop } = await setup();
        const charge = await chargeOf(req, hs);
        const open = await openPayment(hs, charge._id, FEE / 2);
        cancelLink.mockRejectedValueOnce(new Error('mất kết nối'));
        await stop().expect(500);
        expect((await chargeOf(req, hs)).finalAmount).toBe(FEE);

        const { body } = await stop().expect(200);
        expect(body.unpaid).toMatchObject({ updated: 0, cancelledPayments: 1 });
        expect((await payments.findById(open._id).lean())!.status).toBe(
          'cancelled',
        );
        expect((await chargeOf(req, hs)).finalAmount).toBe(FEE);
        expect(
          (await classReqs.findById(req._id).lean())!.financialSnapshot,
        ).toMatchObject({ scholarshipDiscountTotal: 0 });
      });

      it('khoản đã đóng và khoản 0đ giữ nguyên khi chạy lại', async () => {
        const hs = await person();
        const { scholarship } = await grant(hs, { value: 100 });
        const free = await bill((await classOf([hs]))._id);
        const half = await person();
        const other = await grant(half);
        const paid = await bill((await classOf([half]))._id);
        await charges.updateOne(
          { _id: (await chargeOf(paid, half))._id },
          { status: 'paid', paidAt: new Date() },
        );
        for (const id of [scholarship._id, other.scholarship._id]) {
          const stop = () => call('post', `/scholarships/${id}/stop`, STOP);
          const spy = jest
            .spyOn(app.get(PaymentsService), 'repriceUnpaid')
            .mockRejectedValueOnce(new Error('mất kết nối'));
          await stop().expect(500);
          spy.mockRestore();
          expect((await stop().expect(200)).body.unpaid.updated).toBe(0);
        }
        expect(await chargeOf(free, hs)).toMatchObject({
          status: 'paid',
          finalAmount: 0,
        });
        expect(await chargeOf(paid, half)).toMatchObject({
          status: 'paid',
          finalAmount: FEE / 2,
        });
      });

      it('hai admin cùng gửi lại: khoản đổi một lần, gia đình nhận một thông báo', async () => {
        const { hs, req, stop } = await setup();
        const spy = jest
          .spyOn(app.get(PaymentsService), 'repriceUnpaid')
          .mockRejectedValueOnce(new Error('mất kết nối'));
        await stop().expect(500);
        spy.mockRestore();
        const results = await Promise.all([stop(), stop(), stop()]);
        for (const r of results) expect([200, 409]).toContain(r.status);
        expect(
          results.reduce((n, r) => n + (r.body.unpaid?.updated ?? 0), 0),
        ).toBe(1);
        expect((await chargeOf(req, hs)).finalAmount).toBe(FEE);
        const told = (await notesOf(hs)).filter((t) => t.includes('tính lại'));
        expect(told).toHaveLength(1);
      });

      it('lệnh dừng trước không chọn tính lại: không mở lại được để tính', async () => {
        const { hs, req, stop } = await setup();
        await stop({ reason: 'Hết điều kiện' }).expect(200);
        await stop().expect(409);
        expect((await chargeOf(req, hs)).finalAmount).toBe(FEE / 2);
      });
    });

    it('lớp vượt trần sau khi tính lại: cảnh báo tên lớp, khoản vẫn hiện với gia đình', async () => {
      const hs = await person();
      const cls = await classOf([hs], 0);
      await bill(cls._id);
      const { unpaid } = await grant(hs, { value: 90, applyToUnpaid: true });
      expect(unpaid.capExceededClasses).toEqual([cls.name]);
      expect(await get('/payment-requests/my', hs)).toHaveLength(1);
    });

    it('giảm 100%: khoản thành 0đ và đã đóng', async () => {
      const hs = await person();
      const req = await bill((await classOf([hs]))._id);
      await grant(hs, { value: 100, applyToUnpaid: true });
      expect(await chargeOf(req, hs)).toMatchObject({
        finalAmount: 0,
        status: 'paid',
      });
      expect((await classReqs.findById(req._id).lean())!.paidCount).toBe(1);
    });
  });

  describe('link cũ được trả đúng lúc học phí đổi', () => {
    const payOld = async (value: number, before: Json) => {
      const hs = await person();
      if (before.value) await grant(hs, before);
      const req = await bill((await classOf([hs]))._id);
      const charge = await chargeOf(req, hs);
      const open = await openPayment(hs, charge._id, charge.finalAmount);
      const extra: Json = { value, applyToUnpaid: true };
      if (before.value) {
        const { current } = await get(`/scholarships/student/${hs}`);
        extra.replaceId = current._id;
      }
      await grant(hs, extra);
      // Tiền của link cũ vẫn về: webhook ghi nhận cả giao dịch đã đóng.
      const service = app.get(PaymentsService) as unknown as {
        markPaymentSucceeded: (...args: unknown[]) => Promise<unknown>;
      };
      await service.markPaymentSucceeded(
        open._id,
        ['cancelled'],
        {},
        'ipn',
        {},
        'test',
      );
      return {
        payment: (await payments.findById(open._id).lean())!,
        charge: await chargeOf(req, hs),
      };
    };

    it('trả thừa: khoản đã đóng, giao dịch gắn cờ đối soát phần thừa', async () => {
      const { payment, charge } = await payOld(50, {});
      expect(charge).toMatchObject({ status: 'paid', finalAmount: FEE / 2 });
      expect(payment.needsReconciliation).toBe(true);
      expect(payment.reconciliationNote).toContain('thừa 500.000đ');
    });

    it('trả thiếu: khoản vẫn nợ, giao dịch gắn cờ đối soát', async () => {
      const { payment, charge } = await payOld(20, { value: 50 });
      expect(charge).toMatchObject({ status: 'pending', finalAmount: 800_000 });
      expect(payment.needsReconciliation).toBe(true);
    });

    it('học phí đổi trong lúc đang tạo giao dịch: 409, không để lại giao dịch mở', async () => {
      const hs = await person();
      const req = await bill((await classOf([hs]))._id);
      const charge = await chargeOf(req, hs);
      const create = payments.db.model(Payment.name).prototype;
      const save = create.save;
      const spy = jest
        .spyOn(create, 'save')
        .mockImplementationOnce(async function (
          this: unknown,
          ...args: unknown[]
        ) {
          await grant(hs, { applyToUnpaid: true });
          return save.apply(this, args);
        });
      const res = await call(
        'post',
        '/payments/create',
        { requestIds: [String(charge._id)], method: 'CASH' },
        hs,
      ).expect(409);
      spy.mockRestore();
      expect(res.body.code).toBe('PAYMENT_REQUEST_NOT_PAYABLE');
      expect(
        await payments.countDocuments({
          requestIds: charge._id,
          status: 'pending_cash',
        }),
      ).toBe(0);
    });
  });

  describe('khoản vượt trần', () => {
    const over = async () => {
      const [free, half] = [await person(), await person()];
      const parent = await person({
        role: 'parent' as User['role'],
        childrenIds: [half, free],
      } as Partial<User>);
      await grant(free, { value: 100 });
      await grant(half, { value: 50 });
      const cls = await classOf([free, half], 0);
      return { free, half, parent, cls, req: await bill(cls._id) };
    };
    const seenBy = async ({
      half,
      free,
      parent,
    }: Awaited<ReturnType<typeof over>>) => [
      (await get('/payment-requests/my', half)).length,
      (await get('/payment-requests/my/all', half)).length,
      (await get('/payment-requests/my/all', free)).length,
      ...(await get('/payment-requests/my-children', parent)).map(
        (c: Json) => c.requests.length,
      ),
    ];

    it('dùng cấu hình chung: chờ duyệt, gia đình không thấy; duyệt thì thấy và được báo', async () => {
      const s = await over();
      expect(s.req.status).toBe('pending_exception');
      expect(await seenBy(s)).toEqual([0, 0, 0, 0, 0]);
      const charge = await chargeOf(s.req, s.half);
      for (const who of [s.half, s.parent]) {
        await call(
          'get',
          `/payment-requests/${String(charge._id)}`,
          undefined,
          who,
        ).expect(404);
        expect((await notesOf(who)).join()).not.toContain('học phí mới');
      }
      await get(`/payment-requests/${String(charge._id)}`);
      const page = await get(
        `/payment-requests/class?page=1&status=pending_exception&classId=${s.cls._id}`,
      );
      expect(page.items.map((i: Json) => i._id)).toEqual([s.req._id]);
      expect(
        (
          await get(
            `/payment-requests/class?page=1&status=active&classId=${s.cls._id}`,
          )
        ).total,
      ).toBe(0);

      await call(
        'patch',
        `/payment-requests/class/${s.req._id}/exception/approve`,
      ).expect(200);
      expect(await seenBy(s)).toEqual([1, 1, 1, 1, 1]);
      for (const who of [s.half, s.parent]) {
        expect((await notesOf(who)).join()).toMatch(
          /Có khoản học phí mới.*500\.000đ/,
        );
      }
      // Em 0đ không có gì phải đóng.
      expect((await notesOf(s.free)).join()).not.toContain('học phí mới');
      await call(
        'get',
        `/payment-requests/${String(charge._id)}`,
        undefined,
        s.parent,
      ).expect(200);
    });

    it('từ chối: huỷ cả khoản 0đ, gia đình không thấy gì, tạo lại được cùng kỳ', async () => {
      const s = await over();
      const res = await call(
        'patch',
        `/payment-requests/class/${s.req._id}/exception/reject`,
        {
          reason: 'Quá nhiều học bổng',
        },
      ).expect(200);
      expect(res.body.status).toBe('cancelled');
      const all = await charges
        .find({ classPaymentRequestId: new Types.ObjectId(String(s.req._id)) })
        .lean();
      expect(all.map((c) => c.status)).toEqual(['cancelled', 'cancelled']);
      expect(all.every((c) => !c.paidAt)).toBe(true);
      expect(await seenBy(s)).toEqual([0, 0, 0, 0, 0]);
      await bill(s.cls._id, { scholarshipCapPercent: 90 });
      expect(await seenBy(s)).toEqual([1, 1, 1, 1, 1]);
    });

    it('huỷ thẳng khoản đang chờ duyệt (cả khoản tạo từ bản cũ): cũng huỷ khoản 0đ và không hiện với gia đình', async () => {
      const s = await over();
      await classReqs.updateOne(
        { _id: s.req._id },
        { $unset: { neverApproved: 1 } },
      );
      const res = await call('delete', `/payment-requests/class/${s.req._id}`, {
        reason: 'Tạo nhầm lớp',
      }).expect(200);
      expect(res.body.cancelledRequests).toBe(2);
      expect(await seenBy(s)).toEqual([0, 0, 0, 0, 0]);
    });

    it('tính lại khoản đang chờ duyệt: đổi số nhưng không báo gia đình', async () => {
      const s = await over();
      const { current } = await get(`/scholarships/student/${s.half}`);
      await call('patch', `/scholarships/${current._id}`, {
        value: 10,
        reason: 'Giảm mức hỗ trợ',
        applyToUnpaid: true,
      }).expect(200);
      expect((await chargeOf(s.req, s.half)).finalAmount).toBe(900_000);
      expect(await notesOf(s.half)).toEqual([]);
    });

    it('client gửi trần riêng thì theo client; cấu hình chung "chặn" thì không tạo được', async () => {
      const hs = await person();
      await grant(hs);
      const cls = await classOf([hs], 0);
      await call('post', '/payment-requests/class', {
        classId: cls._id,
        title: 'Học phí',
        capExceedPolicy: 'block',
      }).expect(400);
      await call('patch', '/scholarships/settings', {
        capExceedPolicy: 'block',
      }).expect(200);
      await call('post', '/payment-requests/class', {
        classId: cls._id,
        title: 'Học phí',
      }).expect(400);
      expect((await bill(cls._id, { scholarshipCapPercent: 60 })).status).toBe(
        'active',
      );
      await call('patch', '/scholarships/settings', {
        capExceedPolicy: 'request_exception',
      }).expect(200);
    });
  });

  it('học sinh, phụ huynh thấy số tiền giảm nhưng không thấy loại, lý do ở mọi API khoản thu', async () => {
    const hs = await person();
    const parent = await person({
      role: 'parent' as User['role'],
      childrenIds: [hs],
    } as Partial<User>);
    await grant(hs);
    const req = await bill((await classOf([hs]))._id);
    const id = String((await chargeOf(req, hs))._id);
    const seen = [
      ...(await get('/payment-requests/my', hs)),
      ...(await get('/payment-requests/my/all', hs)),
      await get(`/payment-requests/${id}`, hs),
      await get(`/payment-requests/${id}`, parent),
      ...(await get('/payment-requests/my-children', parent))[0].requests,
    ];
    expect(seen).toHaveLength(5);
    for (const charge of seen) {
      expect(charge).toMatchObject({
        _id: id,
        discountAmount: FEE / 2,
        scholarshipPercent: 50,
        scholarshipMode: 'percent',
      });
      expect(JSON.stringify(charge)).not.toMatch(
        /scholarshipType|scholarshipId|teacher_child|Con giáo viên|Con cô Lan/,
      );
    }
    expect(await get(`/payment-requests/${id}`)).toMatchObject({
      scholarshipType: 'teacher_child',
    });
  });
});
