import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as ExcelJS from 'exceljs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ClassEntity } from '../src/classes/schemas/class.schema';
import { AppValidationPipe } from '../src/common/validation';
import { Notification } from '../src/notifications/schemas/notification.schema';
import { PaymentRequestsService } from '../src/payment-requests/payment-requests.service';
import { ClassPaymentRequest } from '../src/payment-requests/schemas/class-payment-request.schema';
import { StudentPaymentRequest } from '../src/payment-requests/schemas/student-payment-request.schema';
import { PayosGateway } from '../src/payments/gateways/payos.gateway';
import { PaymentsService } from '../src/payments/payments.service';
import { Payment } from '../src/payments/schemas/payment.schema';
import { pushTextFor } from '../src/push/push.service';
import { User } from '../src/users/schemas/user.schema';
import { addDaysToDateKey, vnDateKey, vnMonthKey } from '../src/utils/vn-time';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

const FEE = 1_000_000;
const REASON = 'Lý do riêng chỉ admin xem';
const TODAY = vnDateKey(new Date());
const SOON = addDaysToDateKey(TODAY, 20);
const PAST = addDaysToDateKey(TODAY, -5);

/** FIN-04: admin điều chỉnh, miễn, bỏ miễn, gia hạn khoản của một học sinh. */
describe('Sửa khoản thu của từng học sinh (e2e)', () => {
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
  let adminId: string;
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
      email: `u${n}@fin04.test`,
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

  /** Một em có phụ huynh, học cùng ba bạn, có khoản 1.000.000đ đã quá hạn. */
  const setup = async (extra: Json = {}) => {
    const hs = await person();
    const parent = await person({
      role: 'parent' as User['role'],
      childrenIds: [hs],
    } as Partial<User>);
    const mates = await Promise.all([person(), person(), person()]);
    const cls = await classes.create({
      name: `Lớp ${++seq}`,
      subject: 'Toán',
      fee: FEE,
      teacherId: new Types.ObjectId(),
      studentIds: [hs, ...mates].map((id) => new Types.ObjectId(id)),
      status: 'active',
    });
    const { classRequest } = (
      await call('post', '/payment-requests/class', {
        classId: String(cls._id),
        title: 'Học phí',
        periodKey: vnMonthKey(new Date()),
        dueDate: PAST,
        ...extra,
      }).expect(201)
    ).body;
    const classRequestId = String(classRequest._id);
    const chargeFor = async (studentId: string) =>
      (await charges
        .findOne({
          classPaymentRequestId: new Types.ObjectId(classRequestId),
          studentId: new Types.ObjectId(studentId),
        })
        .select('+adjustments')
        .lean())!;
    const charge = await chargeFor(hs);
    const id = String(charge._id);
    return {
      hs,
      parent,
      mates,
      classId: String(cls._id),
      classRequestId,
      id,
      read: () => chargeFor(hs),
      chargeFor,
      classRequest: async () => (await classReqs.findById(classRequestId).lean())!,
      change: (action: string, body: Json = {}, who = 'admin') =>
        call(
          'patch',
          `/payment-requests/student/${id}`,
          { action, reason: REASON, expectedAmount: FEE, ...body },
          who,
        ),
    };
  };

  /** Thêm một khoản thu kỳ khác cho lớp, trả hàm lấy khoản của từng em. */
  const bill = async (classId: string) => {
    const { classRequest } = (
      await call('post', '/payment-requests/class', {
        classId,
        title: 'Học phí kỳ sau',
        periodKey: '2099-01',
      }).expect(201)
    ).body;
    return async (studentId: string) =>
      (await charges
        .findOne({
          classPaymentRequestId: new Types.ObjectId(String(classRequest._id)),
          studentId: new Types.ObjectId(studentId),
        })
        .lean())!;
  };

  const openPayment = (studentId: string, chargeId: string, amount = FEE) =>
    payments.create({
      requestIds: [new Types.ObjectId(chargeId)],
      paidBy: new Types.ObjectId(studentId),
      studentId: new Types.ObjectId(studentId),
      amount,
      method: 'PAYOS',
      status: 'pending',
      vnpTxnRef: `PAYOS_${1767300000000000 + ++seq}`,
    } as Partial<Payment>);
  const notesOf = (id: string) =>
    notes
      .find({ userId: new Types.ObjectId(id), dedupeKey: /^payment:changed:/ })
      .lean();
  const settle = (chargeId: string, paymentId: Types.ObjectId, amount = FEE) =>
    app
      .get(PaymentRequestsService)
      .markAsPaid([chargeId], paymentId, { receivedAmount: amount });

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
    adminId = await person({ role: 'admin' as User['role'], name: 'Cô Quản' });
    tokens.admin = tokens[adminId];
  }, 60000);

  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
    await mongo?.stop();
  });

  it('điều chỉnh: đổi số phải đóng, giữ học phí gốc, huỷ link cũ, tính lại số của lớp', async () => {
    const s = await setup();
    const open = await openPayment(s.hs, s.id);
    cancelLink.mockClear();
    const { body } = await s
      .change('adjust', { newAmount: 700_000 })
      .expect(200);
    expect(body).toMatchObject({
      cancelledPayments: 1,
      charge: {
        _id: s.id,
        status: 'pending',
        baseAmount: FEE,
        discountAmount: 0,
        finalAmount: 700_000,
        adjusted: true,
        isOverdue: true,
        studentId: { _id: s.hs },
      },
    });
    expect(body.charge.adjustments).toEqual([
      {
        action: 'adjust',
        at: expect.any(String),
        by: { _id: adminId, name: 'Cô Quản' },
        from: FEE,
        to: 700_000,
        reason: REASON,
      },
    ]);
    expect(cancelLink).toHaveBeenCalledTimes(1);
    const closed = (await payments.findById(open._id).lean())!;
    expect(closed.status).toBe('cancelled');
    expect(JSON.stringify(closed)).not.toContain(REASON);
    expect(await s.classRequest()).toMatchObject({
      adjustmentTotal: 300_000,
      waivedCount: 0,
      financialSnapshot: {
        listedRevenue: 4 * FEE,
        scholarshipDiscountTotal: 0,
        outstandingAmount: 3_700_000,
        overdueDebtAmount: 3_700_000,
      },
    });
  });

  it('miễn rồi bỏ miễn: không còn nợ, không vào doanh thu, về lại đúng số trước khi miễn', async () => {
    const s = await setup();
    await s.change('adjust', { newAmount: 800_000 }).expect(200);
    await openPayment(s.hs, s.id, 800_000);
    const waived = await s
      .change('waive', { expectedAmount: 800_000 })
      .expect(200);
    expect(waived.body).toMatchObject({
      cancelledPayments: 1,
      charge: { status: 'waived', finalAmount: 800_000, isOverdue: false },
    });
    expect(await s.classRequest()).toMatchObject({
      waivedCount: 1,
      paidCount: 0,
      totalCollected: 0,
      adjustmentTotal: 0,
      financialSnapshot: {
        outstandingAmount: 3 * FEE,
        overdueDebtAmount: 3 * FEE,
        collectedRevenue: 0,
      },
    });
    expect(await get('/payment-requests/my', s.hs)).toEqual([]);

    const back = await s
      .change('unwaive', { expectedAmount: 800_000 })
      .expect(200);
    expect(back.body.charge).toMatchObject({
      status: 'pending',
      finalAmount: 800_000,
      isOverdue: true,
    });
    expect(
      back.body.charge.adjustments.map((a: Json) => [a.action, a.from, a.to]),
    ).toEqual([
      ['adjust', FEE, 800_000],
      ['waive', 800_000, 0],
      ['unwaive', 0, 800_000],
    ]);
    expect(await s.classRequest()).toMatchObject({
      waivedCount: 0,
      adjustmentTotal: 200_000,
    });
  });

  it('gia hạn: đổi hạn riêng của em, hết quá hạn ngay, link đang mở vẫn dùng được', async () => {
    const s = await setup();
    const open = await openPayment(s.hs, s.id);
    cancelLink.mockClear();
    const { body } = await s
      .change('extend', { newDueDate: SOON })
      .expect(200);
    expect(body).toMatchObject({
      cancelledPayments: 0,
      charge: {
        status: 'pending',
        finalAmount: FEE,
        adjusted: false,
        isOverdue: false,
        dueDate: `${SOON}T00:00:00.000Z`,
      },
    });
    expect(body.charge.adjustments[0]).toMatchObject({
      action: 'extend',
      from: `${PAST}T00:00:00.000Z`,
      to: `${SOON}T00:00:00.000Z`,
    });
    expect(cancelLink).not.toHaveBeenCalled();
    expect((await payments.findById(open._id).lean())!.status).toBe('pending');
    expect((await s.chargeFor(s.mates[0])).dueDate).toEqual(new Date(PAST));
    await s.change('extend', { newDueDate: TODAY }).expect(200);
  });

  it('gia hạn khoản chưa có hạn nộp: lịch sử ghi hạn cũ là null', async () => {
    const s = await setup({ dueDate: undefined });
    const { body } = await s
      .change('extend', { newDueDate: SOON })
      .expect(200);
    expect(body.charge.adjustments[0].from).toBeNull();
  });

  it('dữ liệu sai: trả đúng mã, không ghi gì', async () => {
    const s = await setup();
    const bad = async (action: string, body: Json, code: string) =>
      expect((await s.change(action, body).expect(400)).body.code).toBe(code);
    for (const newAmount of [0, -1, 999, 1000.5, FEE + 1, FEE]) {
      await bad('adjust', { newAmount }, 'CHARGE_AMOUNT_INVALID');
    }
    for (const newDueDate of [
      addDaysToDateKey(TODAY, -1),
      PAST,
      'mai',
      '2099-02-31',
      '2099-13-01',
    ]) {
      await bad('extend', { newDueDate }, 'CHARGE_DUE_DATE_INVALID');
    }
    await bad('adjust', {}, 'VALIDATION_FAILED');
    await bad('extend', {}, 'VALIDATION_FAILED');
    await bad('delete', {}, 'VALIDATION_FAILED');
    await bad('waive', { reason: '  abcd  ' }, 'VALIDATION_FAILED');
    await bad('waive', { reason: 'a'.repeat(501) }, 'VALIDATION_FAILED');
    await bad('waive', { expectedAmount: undefined }, 'VALIDATION_FAILED');
    const after = await s.read();
    expect(after).toMatchObject({ status: 'pending', finalAmount: FEE });
    expect(after.adjustments).toBeUndefined();
  });

  it('sai trạng thái: trả đúng mã', async () => {
    const s = await setup();
    const conflict = async (action: string, code: string, body: Json = {}) =>
      expect((await s.change(action, body).expect(409)).body.code).toBe(code);
    await conflict('unwaive', 'CHARGE_NOT_WAIVED');
    await conflict('waive', 'CHARGE_CHANGED', { expectedAmount: FEE - 1 });
    await s.change('waive').expect(200);
    await conflict('waive', 'CHARGE_WAIVED');
    await conflict('adjust', 'CHARGE_WAIVED', { newAmount: 500_000 });
    await conflict('extend', 'CHARGE_WAIVED', { newDueDate: SOON });
    // Lớp huỷ khoản thu: em được miễn giữ nguyên, không mở lại được.
    await call(
      'delete',
      `/payment-requests/class/${s.classRequestId}`,
    ).expect(200);
    expect((await s.read()).status).toBe('waived');
    await conflict('unwaive', 'CHARGE_CANCELLED');

    const paid = await setup();
    await settle(paid.id, new Types.ObjectId());
    const res = await paid.change('waive').expect(409);
    expect(res.body.code).toBe('CHARGE_ALREADY_PAID');

    const pending = await setup();
    await classReqs.updateOne(
      { _id: pending.classRequestId },
      { status: 'pending_exception' },
    );
    expect((await pending.change('waive').expect(409)).body.code).toBe(
      'CHARGE_PENDING_EXCEPTION',
    );

    for (const id of [String(new Types.ObjectId()), 'abc']) {
      await call('patch', `/payment-requests/student/${id}`, {
        action: 'waive',
        reason: REASON,
        expectedAmount: FEE,
      }).expect(404);
    }
    await s.change('waive', {}, s.hs).expect(403);
    await s.change('waive', {}, s.parent).expect(403);
  });

  it('hai admin cùng sửa: đúng một người được', async () => {
    const s = await setup();
    const results = await Promise.all([
      s.change('adjust', { newAmount: 600_000 }),
      s.change('adjust', { newAmount: 400_000 }),
      s.change('waive'),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(2);
    expect((await s.read()).adjustments).toHaveLength(1);
  });

  it('gia đình đóng đúng lúc admin lưu: khoản đã đóng không bị ghi đè', async () => {
    const s = await setup();
    const real = charges.findOneAndUpdate.bind(charges);
    const spy = jest
      .spyOn(charges, 'findOneAndUpdate')
      .mockImplementationOnce(((...args: Parameters<typeof real>) =>
        settle(s.id, new Types.ObjectId()).then(() => real(...args))) as never);
    const res = await s.change('adjust', { newAmount: 500_000 }).expect(409);
    spy.mockRestore();
    expect(res.body.code).toBe('CHARGE_ALREADY_PAID');
    expect(await s.read()).toMatchObject({ status: 'paid', finalAmount: FEE });
  });

  it('tiền về sau khi miễn hoặc giảm: không mất tiền, gắn cờ đối soát', async () => {
    const waived = await setup();
    await waived.change('waive').expect(200);
    expect(await settle(waived.id, new Types.ObjectId())).toMatchObject({
      settled: 0,
      unsettled: 1,
    });
    expect((await waived.read()).status).toBe('waived');
    const reduced = await setup();
    await reduced.change('adjust', { newAmount: 700_000 }).expect(200);
    expect(await settle(reduced.id, new Types.ObjectId())).toMatchObject({
      settled: 1,
      overpaid: 300_000,
    });
  });

  it('admin tăng số tiền đúng lúc tiền về: khoản vẫn còn nợ, giao dịch bị gắn cờ đối soát', async () => {
    const s = await setup();
    await s.change('adjust', { newAmount: 700_000 }).expect(200);
    const open = await payments.create({
      requestIds: [new Types.ObjectId(s.id)],
      paidBy: new Types.ObjectId(s.hs),
      studentId: new Types.ObjectId(s.hs),
      amount: 700_000,
      method: 'CASH',
      status: 'pending_cash',
    } as Partial<Payment>);
    const real = charges.updateMany.bind(charges);
    const spy = jest
      .spyOn(charges, 'updateMany')
      .mockImplementationOnce(((...args: Parameters<typeof real>) =>
        charges
          .updateOne({ _id: s.id }, { finalAmount: FEE })
          .then(() => real(...args))) as never);
    await call('post', '/payments/cash/confirm', {
      paymentId: String(open._id),
    }).expect(201);
    spy.mockRestore();
    expect(await s.read()).toMatchObject({
      status: 'pending',
      finalAmount: FEE,
    });
    expect(await payments.findById(open._id).lean()).toMatchObject({
      status: 'success',
      needsReconciliation: true,
    });
  });

  it('lớp huỷ khoản thu đúng lúc bỏ miễn: khoản vừa mở lại bị huỷ theo', async () => {
    const s = await setup();
    await s.change('waive').expect(200);
    const real = charges.findOneAndUpdate.bind(charges);
    const spy = jest
      .spyOn(charges, 'findOneAndUpdate')
      .mockImplementationOnce(((...args: Parameters<typeof real>) =>
        call('delete', `/payment-requests/class/${s.classRequestId}`)
          .expect(200)
          .then(() => real(...args))) as never);
    await s.change('unwaive').expect(200);
    spy.mockRestore();
    expect((await s.read()).status).toBe('cancelled');
  });

  it('không tạo được giao dịch cho khoản được miễn', async () => {
    const s = await setup();
    await s.change('waive').expect(200);
    const res = await call(
      'post',
      '/payments/create',
      { requestIds: [s.id], method: 'CASH' },
      s.hs,
    ).expect(400);
    expect(res.body).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      code: 'CHARGE_NOT_PAYABLE',
      message: 'Một số yêu cầu không hợp lệ hoặc đã được thanh toán',
    });
    // Miễn xen vào lúc đang tạo link: giao dịch phải bị coi là cũ.
    expect(
      await app
        .get(PaymentRequestsService)
        .isPaymentStale([new Types.ObjectId(s.id)], FEE),
    ).toBe(true);
  });

  describe('gia đình đang mở màn thanh toán với số cũ', () => {
    const create = (who: string, requestIds: string[], extra: Json = {}) =>
      call(
        'post',
        '/payments/create',
        { requestIds, method: 'CASH', ...extra },
        who,
      );
    const paymentsOf = (id: string) =>
      payments.find({ requestIds: new Types.ObjectId(id) }).lean();

    it('app cũ không gửi expectedAmount: vẫn tạo theo số mới như trước', async () => {
      const s = await setup();
      await s.change('adjust', { newAmount: 700_000 }).expect(200);
      await create(s.hs, [s.id]).expect(201);
      expect((await paymentsOf(s.id)).map((p) => p.amount)).toEqual([700_000]);
    });

    it('số đang hiện khác tổng hiện tại: 409, không tạo mới, không huỷ giao dịch đang mở', async () => {
      const s = await setup();
      const other = await bill(s.classId);
      const otherId = String((await other(s.hs))._id);
      await s.change('adjust', { newAmount: 700_000 }).expect(200);
      await openPayment(s.hs, s.id, 700_000);
      cancelLink.mockClear();

      const ids = [s.id, otherId];
      const res = await create(s.hs, ids, { expectedAmount: 2 * FEE }).expect(
        409,
      );
      expect(res.body).toEqual({
        statusCode: 409,
        code: 'CHARGE_AMOUNT_CHANGED',
        message:
          'Số tiền phải đóng vừa thay đổi, hiện là 1.700.000đ. Vui lòng xem lại trước khi thanh toán.',
        currentAmount: 1_700_000,
      });
      expect((await paymentsOf(s.id)).map((p) => p.status)).toEqual([
        'pending',
      ]);
      expect(cancelLink).not.toHaveBeenCalled();
      await create(s.hs, ids, { expectedAmount: 1_700_000 }).expect(201);
      expect((await paymentsOf(s.id)).map((p) => [p.status, p.amount])).toEqual(
        [
          ['cancelled', 700_000],
          ['pending_cash', 1_700_000],
        ],
      );
    });

    it('khoản không còn đóng được thì báo trước lệch tiền; số sai dạng thì 400', async () => {
      const s = await setup();
      await s.change('adjust', { newAmount: 700_000 }).expect(200);
      for (const expectedAmount of [-1, 1.5, '700000', 'abc']) {
        const res = await create(s.hs, [s.id], { expectedAmount }).expect(400);
        expect(res.body.code).toBe('VALIDATION_FAILED');
      }
      await s.change('waive', { expectedAmount: 700_000 }).expect(200);
      const res = await create(s.hs, [s.id], { expectedAmount: FEE }).expect(
        400,
      );
      expect(res.body.code).toBe('CHARGE_NOT_PAYABLE');
    });

    it('admin sửa đúng lúc đang tạo: không giao dịch nào còn mở, trả đúng mã', async () => {
      const during = async (
        s: Awaited<ReturnType<typeof setup>>,
        edit: () => PromiseLike<unknown>,
      ) => {
        // Bước này nằm sau lúc so số tiền và trước lúc lưu giao dịch.
        const spy = jest
          .spyOn(PaymentsService.prototype as Json, 'supersedeOpenPayments')
          .mockImplementationOnce(async () => {
            await edit();
          });
        const res = await create(s.hs, [s.id], { expectedAmount: FEE });
        spy.mockRestore();
        expect((await paymentsOf(s.id)).map((p) => p.status)).toEqual([
          'cancelled',
        ]);
        return res;
      };
      const adjusted = await setup();
      const res = await during(adjusted, () =>
        adjusted.change('adjust', { newAmount: 700_000 }).expect(200),
      );
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        code: 'CHARGE_AMOUNT_CHANGED',
        currentAmount: 700_000,
      });
      const waived = await setup();
      const gone = await during(waived, () =>
        waived.change('waive').expect(200),
      );
      expect([gone.status, gone.body.code]).toEqual([
        400,
        'CHARGE_NOT_PAYABLE',
      ]);
    });
  });

  it('đổi học bổng có tính lại: giữ số đã điều chỉnh, báo số khoản được giữ', async () => {
    const s = await setup();
    await s.change('adjust', { newAmount: 900_000 }).expect(200);
    const { body } = await call('post', '/scholarships', {
      studentId: s.hs,
      typeId: '5c0000000000000000000001',
      mode: 'percent',
      value: 50,
      fromPeriod: vnMonthKey(new Date()),
      toPeriod: null,
      reason: 'Con cô Lan',
      applyToUnpaid: true,
    }).expect(201);
    expect(body.unpaid).toMatchObject({ updated: 0, keptAdjusted: 1 });
    expect(await s.read()).toMatchObject({
      finalAmount: 900_000,
      discountAmount: 0,
    });
  });

  it('admin thấy lịch sử; học sinh, phụ huynh không thấy lý do ở API, thông báo hay push', async () => {
    const s = await setup();
    await s.change('adjust', { newAmount: 700_000 }).expect(200);
    await s.change('extend', {
      expectedAmount: 700_000,
      newDueDate: SOON,
    }).expect(200);
    await s.change('waive', { expectedAmount: 700_000 }).expect(200);
    const list = await get(
      `/payment-requests/class/${s.classRequestId}/students`,
    );
    expect(list).toMatchObject({ total: 4, paid: 0, pending: 3, waived: 1 });
    const mine = list.students.find((c: Json) => c._id === s.id);
    expect(mine.adjustments).toHaveLength(3);
    expect(mine.adjustments[2].by).toEqual({ _id: adminId, name: 'Cô Quản' });
    expect(
      list.students.find((c: Json) => c._id !== s.id).adjustments,
    ).toEqual([]);

    await s.change('unwaive', { expectedAmount: 700_000 }).expect(200);
    const views = [
      await get('/payment-requests/my', s.hs),
      await get('/payment-requests/my/all', s.hs),
      await get('/payment-requests/my-children', s.parent),
      await get(`/payment-requests/${s.id}`, s.hs),
      await get(`/payment-requests/${s.id}`, s.parent),
    ];
    for (const view of views) {
      const text = JSON.stringify(view);
      expect(text).toContain(s.id);
      expect(text).toContain('"adjusted":true');
      expect(text).not.toContain('adjustments');
      expect(text).not.toContain(REASON);
    }

    for (const who of [s.hs, s.parent]) {
      const sent = await notesOf(who);
      expect(sent.map((n) => n.title)).toEqual([
        'Học phí vừa được điều chỉnh',
        'Hạn nộp học phí vừa thay đổi',
        'Khoản học phí được miễn',
        'Khoản học phí không còn được miễn',
      ]);
      expect(sent[0].body).toContain('1.000.000đ thành 700.000đ');
      expect(sent[1].body).toContain(SOON.split('-').reverse().join('/'));
      expect(sent[3].body).toContain('phải đóng 700.000đ');
      for (const n of sent) {
        expect(JSON.stringify(n)).not.toContain(REASON);
        expect(JSON.stringify(pushTextFor(n))).not.toMatch(/lý do|700/i);
        expect(n.link).toBe(`/(tabs)/payments?child=${s.hs}&request=${s.id}`);
      }
    }
  });

  it('huỷ khoản thu của lớp: "Đã thu" giữ nguyên số tiền đã nhận, các số khác bỏ khoản đã huỷ', async () => {
    const s = await setup();
    const summary = () =>
      get(`/payment-requests/class/summary?classId=${s.classId}`);
    await settle(s.id, new Types.ObjectId());
    expect(await summary()).toMatchObject({
      requestCount: 1,
      totalCollected: FEE,
      unpaidCount: 3,
      overdueRequestCount: 1,
      overdueAmount: 3 * FEE,
    });
    await call('delete', `/payment-requests/class/${s.classRequestId}`).expect(
      200,
    );
    expect(await summary()).toMatchObject({
      requestCount: 0,
      totalCollected: FEE,
      unpaidCount: 0,
      overdueRequestCount: 0,
      overdueAmount: 0,
    });

    // Khoản 0đ của em học bổng 100% không làm đổi số tiền, kể cả khi khoản thu bị huỷ.
    await users.updateOne(
      { _id: s.mates[0] },
      { hasScholarship: true, scholarshipPercent: 100 },
    );
    const second = await bill(s.classId);
    const free = await second(s.mates[0]);
    expect([free.status, free.finalAmount]).toEqual(['paid', 0]);
    const paid = { requestCount: 1, totalCollected: FEE, unpaidCount: 3 };
    expect(await summary()).toMatchObject(paid);
    await call(
      'delete',
      `/payment-requests/class/${String(free.classPaymentRequestId)}`,
    ).expect(200);
    expect(await summary()).toMatchObject({
      requestCount: 0,
      totalCollected: FEE,
      unpaidCount: 0,
    });
  });

  it('các con số tổng không đếm em được miễn', async () => {
    const s = await setup();
    const q = `classId=${s.classId}`;
    const unpaid = async () =>
      (await get(`/payment-requests/class/summary?${q}`)).unpaidCount;
    // Khoản tạo trước bản này chưa có hai trường mới.
    await classReqs.updateOne(
      { _id: s.classRequestId },
      { $unset: { waivedCount: 1, adjustmentTotal: 1 } },
    );
    expect(await unpaid()).toBe(4);
    await s.change('waive').expect(200);
    expect(await unpaid()).toBe(3);
    const payer = await s.chargeFor(s.mates[0]);
    await settle(String(payer._id), new Types.ObjectId());
    expect(await unpaid()).toBe(2);
    const row = (await get(`/payment-requests/class?${q}`))[0];
    expect(row).toMatchObject({ waivedCount: 1, paidCount: 1 });

    const health = (await get('/admin/finance/class-health?branchId=ALL')).find(
      (i: Json) => i.classRequestId === s.classRequestId,
    );
    expect(health).toMatchObject({ waivedCount: 1, totalStudents: 4 });
    expect(health.paidRate).toBeCloseTo(1 / 3);
    expect(health.snapshot.actualCollectionRate).toBeCloseTo(1 / 3);
  });

  it('báo cáo công nợ: em được miễn ghi "Được miễn", phải đóng 0đ, có cột Điều chỉnh', async () => {
    const s = await setup();
    await s.change('waive').expect(200);
    const mate = await s.chargeFor(s.mates[0]);
    await call('patch', `/payment-requests/student/${String(mate._id)}`, {
      action: 'adjust',
      newAmount: 600_000,
      expectedAmount: FEE,
      reason: REASON,
    }).expect(200);
    const res = await call(
      'get',
      `/reports/tuition-debt.xlsx?classId=${s.classId}`,
    )
      .buffer(true)
      .parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(res.body);
    const rows: unknown[][] = [];
    for (const sheet of book.worksheets) {
      sheet.eachRow((r) => rows.push((r.values as unknown[]).slice(1)));
    }
    // Cột 10 phải đóng, 11 trạng thái, 14 điều chỉnh.
    const detail = rows.filter((r) => r[4] === 'Học phí');
    expect(detail.map((r) => [r[9], r[10], r[13]])).toEqual(
      expect.arrayContaining([
        [0, 'Được miễn', -FEE],
        [600_000, 'Quá hạn', -400_000],
        [FEE, 'Quá hạn', undefined],
      ]),
    );
    expect(detail).toHaveLength(4);
    // Tổng phải đóng của lớp: 600.000đ và hai em đủ học phí.
    expect(rows.some((r) => r.includes(2_600_000))).toBe(true);
  });
});
