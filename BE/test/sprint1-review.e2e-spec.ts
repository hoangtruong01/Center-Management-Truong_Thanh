/**
 * Lỗi tìm được khi review Sprint 1 (26/12): mỗi ca tái hiện một lỗi.
 * Đối soát hoàn/giữ tiền (FIN-02), huỷ khi đang tạo link và huỷ dở dang (FIN-01),
 * khoản HS mồ côi và backfill (FIN-03), 2 lời mời cùng email (DAT-01), ngày sai (FIN-02).
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { PayOS } from '@payos/node';
import { AppModule } from '../src/app.module';
import { PayosGateway } from '../src/payments/gateways/payos.gateway';
import { PaymentRequestsService } from '../src/payment-requests/payment-requests.service';
import { UsersService } from '../src/users/users.service';
import { runBackfillPeriod } from '../src/scripts/payment-requests-backfill-period';

const CHECKSUM_KEY = 'review-checksum-key';
const AMOUNT = 1_000_000;

describe('Review Sprint 1 (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let db: Connection;
  let payments: Model<any>;
  let classReqs: Model<any>;
  let studentReqs: Model<any>;
  let users: Model<any>;
  let invites: Model<any>;
  let adminId: Types.ObjectId;
  let studentId: Types.ObjectId;
  const tokens: Record<string, string> = {};
  const signer = new PayOS({
    clientId: 'c',
    apiKey: 'k',
    checksumKey: CHECKSUM_KEY,
  });
  let createLink: jest.SpyInstance;
  let cancelLink: jest.SpyInstance;
  let seq = 1767100000000000;

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  /** 1 khoản lớp, 1 khoản của HS đang nợ. */
  const seedRequest = async () => {
    const classId = new Types.ObjectId();
    const cls = await classReqs.create({
      classId,
      title: 'Học phí',
      amount: AMOUNT,
      createdBy: adminId,
      className: 'Toán 9A',
      status: 'active',
    });
    const req = await studentReqs.create({
      classPaymentRequestId: cls._id,
      classId,
      studentId,
      studentName: 'HS',
      className: 'Toán 9A',
      title: 'Học phí',
      baseAmount: AMOUNT,
      finalAmount: AMOUNT,
    });
    return { cls, req };
  };
  const pay = (reqId: unknown, method = 'PAYOS') =>
    http()
      .post('/payments/create')
      .set(as('hs'))
      .send({ requestIds: [String(reqId)], method });
  const cancel = (id: unknown) =>
    http()
      .delete(`/payment-requests/class/${String(id)}`)
      .set(as('admin'))
      .send({ reason: 'Lớp nghỉ tháng này' });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.PAYOS_CLIENT_ID = 'c';
    process.env.PAYOS_API_KEY = 'k';
    process.env.PAYOS_CHECKSUM_KEY = CHECKSUM_KEY;
    createLink = jest.spyOn(PayosGateway.prototype, 'createPayment');
    cancelLink = jest
      .spyOn(PayosGateway.prototype, 'cancelPaymentLink')
      .mockResolvedValue(undefined);

    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    db = app.get(getConnectionToken());
    payments = app.get(getModelToken('Payment'));
    classReqs = app.get(getModelToken('ClassPaymentRequest'));
    studentReqs = app.get(getModelToken('StudentPaymentRequest'));
    users = app.get(getModelToken('User'));
    invites = app.get(getModelToken('InviteToken'));
    await users.syncIndexes();

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const [a, s] = await users.create([
      { name: 'Admin', email: 'admin@rv.test', passwordHash, role: 'admin', status: 'active' },
      { name: 'HS', email: 'hs@rv.test', passwordHash, role: 'student', status: 'active' },
    ]);
    adminId = a._id;
    studentId = s._id;
    for (const who of ['admin', 'hs']) {
      const r = await http()
        .post('/auth/login')
        .send({ email: `${who}@rv.test`, password: 'Test123!' });
      tokens[who] = r.body.accessToken;
    }
  });

  beforeEach(() => {
    cancelLink.mockClear();
    createLink.mockReset().mockImplementation(async (p: any) => ({
      paymentUrl: 'https://pay.test/x',
      vnpTxnRef: `PAYOS_${p.orderCode}`,
    }));
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('Lỗi 1, 6: kết quả đối soát', () => {
    const NOTE = 'Đã xử lý với phụ huynh';
    const flagged = async () => {
      seq += 1;
      const { req } = await seedRequest();
      const p = await payments.create({
        requestIds: [req._id],
        paidBy: studentId,
        studentId,
        amount: AMOUNT,
        method: 'PAYOS',
        status: 'success',
        paidAt: new Date(),
        vnpTxnRef: `PAYOS_${seq}`,
        needsReconciliation: true,
        reconciliationNote: 'Trả trùng khoản phí',
      });
      await studentReqs.updateOne({ _id: req._id }, { status: 'cancelled' });
      return { p, orderCode: seq };
    };
    const resolve = (id: unknown, body: object) =>
      http()
        .post(`/payments/admin/${String(id)}/reconciliation/resolve`)
        .set(as('admin'))
        .send(body);
    /** Doanh thu hiện tại ở cả 3 API. */
    const revenue = async () => {
      const year = new Date(Date.now() + 7 * 3600_000).getUTCFullYear();
      const [o, f, s] = await Promise.all([
        http().get('/payments/admin/finance-overview').set(as('admin')).expect(200),
        http().get(`/admin/finance/dashboard?branchId=ALL&year=${year}`).set(as('admin')).expect(200),
        http().get('/admin/stats/overview').set(as('admin')).expect(200),
      ]);
      expect(o.body.byMethod.PAYOS).toBe(o.body.summary.totalRevenue);
      return [
        o.body.summary.totalRevenue,
        f.body.summary.totalRevenue,
        (s.body.overview ?? s.body).revenue.thisMonth,
      ];
    };
    const same = (n: number) => [n, n, n];

    beforeEach(() => payments.deleteMany({}));

    it('hoàn toàn bộ: không cộng vào doanh thu ở cả 3 API', async () => {
      const { p } = await flagged();
      expect(await revenue()).toEqual(same(0));
      await resolve(p._id, { note: NOTE, outcome: 'refunded' }).expect(201);
      expect(await revenue()).toEqual(same(0));
      expect(await payments.findById(p._id).lean()).toMatchObject({
        needsReconciliation: false,
        reconciliationOutcome: 'refunded',
        refundedAmount: AMOUNT,
      });
    });

    it('hoàn một phần: doanh thu = tiền thu trừ tiền hoàn', async () => {
      const { p } = await flagged();
      await resolve(p._id, {
        note: NOTE,
        outcome: 'refunded',
        refundedAmount: 400_000,
      }).expect(201);
      expect(await revenue()).toEqual(same(600_000));
    });

    it('giữ tiền: cộng đủ', async () => {
      const { p } = await flagged();
      await resolve(p._id, { note: NOTE, outcome: 'kept' }).expect(201);
      expect(await revenue()).toEqual(same(AMOUNT));
    });

    it('thiếu outcome, số tiền hoàn sai: 400 và vẫn còn cờ', async () => {
      const { p } = await flagged();
      for (const bad of [
        {},
        { outcome: 'x' },
        { outcome: 'refunded', refundedAmount: 0 },
        { outcome: 'refunded', refundedAmount: 1.5 },
        { outcome: 'refunded', refundedAmount: AMOUNT + 1 },
        { outcome: 'kept', refundedAmount: 1000 },
      ]) {
        await resolve(p._id, { note: NOTE, ...bad }).expect(400);
      }
      expect((await payments.findById(p._id)).needsReconciliation).toBe(true);
    });

    it('webhook gửi lại sau khi đã xử lý: không gắn cờ lại, doanh thu không đổi', async () => {
      const { p, orderCode } = await flagged();
      await resolve(p._id, { note: NOTE, outcome: 'refunded' }).expect(201);
      const data = {
        orderCode, amount: AMOUNT, description: 'x', accountNumber: '1',
        reference: 'FT1', transactionDateTime: '2026-12-25 10:00:00', currency: 'VND',
        paymentLinkId: 'l', code: '00', desc: 'success', counterAccountBankId: '',
        counterAccountBankName: '', counterAccountName: '', counterAccountNumber: '',
        virtualAccountName: '', virtualAccountNumber: '',
      };
      const signature = await signer.crypto.createSignatureFromObj(data, CHECKSUM_KEY);
      await http()
        .post('/payments/payos/webhook')
        .send({ code: '00', desc: 'success', success: true, data, signature })
        .expect(200);
      expect((await payments.findById(p._id)).needsReconciliation).toBe(false);
      expect(await revenue()).toEqual(same(0));
    });
  });

  describe('Lỗi 2: huỷ khoản thu trong lúc đang tạo thanh toán', () => {
    it('huỷ khi PayOS đang tạo link: link bị huỷ, không trả cho người dùng (409)', async () => {
      const { cls, req } = await seedRequest();
      createLink.mockImplementation(async (p: any) => {
        await cancel(cls._id).expect(200);
        cancelLink.mockClear(); // lần huỷ link trước đó là vô ích vì link chưa tồn tại
        return { paymentUrl: 'https://pay.test/x', vnpTxnRef: `PAYOS_${p.orderCode}` };
      });
      const res = await pay(req._id);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('PAYMENT_REQUEST_NOT_PAYABLE');
      expect(cancelLink).toHaveBeenCalledTimes(1);
      expect((await payments.findOne({ requestIds: req._id })).status).toBe('cancelled');
    });

    it.each(['PAYOS', 'CASH'])('huỷ trước khi lưu giao dịch %s: 409, giao dịch bị đóng', async (method) => {
      const { cls, req } = await seedRequest();
      const service: any = app.get(PaymentRequestsService);
      const real = service.validateRequestsForPayment.bind(service);
      const v = jest
        .spyOn(service, 'validateRequestsForPayment')
        .mockImplementationOnce(async (...args: unknown[]) => {
          const ok = await real(...args);
          await cancel(cls._id).expect(200);
          return ok;
        });
      const res = await pay(req._id, method);
      v.mockRestore();
      expect(res.status).toBe(409);
      expect((await payments.findOne({ requestIds: req._id })).status).toBe('cancelled');
    });
  });

  describe('Lỗi 3: lần huỷ trước chết giữa chừng', () => {
    it('lớp đã huỷ mà khoản HS và giao dịch còn mở: huỷ lại dọn nốt, giữ lý do cũ; lần sau mới 409', async () => {
      const { cls, req } = await seedRequest();
      await pay(req._id).expect(201);
      await classReqs.updateOne(
        { _id: cls._id },
        { status: 'cancelled', cancelReason: 'Lý do ban đầu', cancelledBy: adminId, cancelledAt: new Date() },
      );
      const res = await cancel(cls._id);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ cancelledRequests: 1, cancelledPayments: 1 });
      expect(await studentReqs.findById(req._id).lean()).toMatchObject({
        status: 'cancelled',
        cancelReason: 'Lý do ban đầu',
      });
      const again = await cancel(cls._id);
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('PAYMENT_REQUEST_ALREADY_CANCELLED');
    });

    it('chỉ còn giao dịch mở (khoản HS đã huỷ xong): huỷ lại vẫn đóng được', async () => {
      const { cls, req } = await seedRequest();
      await pay(req._id).expect(201);
      await classReqs.updateOne({ _id: cls._id }, { status: 'cancelled' });
      await studentReqs.updateOne({ _id: req._id }, { status: 'cancelled' });
      await cancel(cls._id).expect(200);
      expect((await payments.findOne({ requestIds: req._id })).status).toBe('cancelled');
      await cancel(cls._id).expect(409);
    });
  });

  it('Lỗi 4: khoản HS không có bản ghi lớp thì không thanh toán được', async () => {
    const { cls, req } = await seedRequest();
    await classReqs.deleteOne({ _id: cls._id });
    const res = await pay(req._id);
    expect(res.status).toBe(400);
    expect(await payments.countDocuments({ requestIds: req._id })).toBe(0);
  });

  it('Lỗi 8: khoản bị huỷ giữa lúc backfill đọc và ghi thì không được gán activePeriodKey', async () => {
    const { cls } = await seedRequest();
    const real = db.db!.collection('classpaymentrequests');
    // Bọc collection: ngay sau khi script đọc xong thì khoản bị huỷ.
    const wrapped: any = new Proxy(db.db!, {
      get(target, prop) {
        if (prop !== 'collection') {
          const v = (target as any)[prop];
          return typeof v === 'function' ? v.bind(target) : v;
        }
        return () =>
          new Proxy(real, {
            get(col, p) {
              if (['updateOne', 'bulkWrite', 'updateMany'].includes(String(p))) {
                return async (...args: unknown[]) => {
                  await real.updateOne({ _id: cls._id }, { $set: { status: 'cancelled' } });
                  return (col as any)[p](...args);
                };
              }
              const v = (col as any)[p];
              return typeof v === 'function' ? v.bind(col) : v;
            },
          });
      },
    });
    await runBackfillPeriod(wrapped, { apply: true });
    const after = await real.findOne({ _id: cls._id });
    expect(after!.status).toBe('cancelled');
    expect(after!.activePeriodKey).toBeUndefined();
  });

  it('Lỗi 9: 2 lời mời khác nhau, cùng email, chạy song song: không có 500, chỉ 1 tài khoản', async () => {
    const expiredAt = new Date(Date.now() + 3600_000);
    await invites.create([
      { token: 'rv-a', role: 'student', expiredAt, branchId: String(new Types.ObjectId()), createdBy: String(adminId) },
      { token: 'rv-b', role: 'student', expiredAt, branchId: String(new Types.ObjectId()), createdBy: String(adminId) },
    ]);
    // Cả hai cùng qua bước kiểm trùng trước khi bên nào kịp lưu.
    const service: any = app.get(UsersService);
    const realCode = service.generateUserCode.bind(service);
    let waiting = 0;
    let open: () => void = () => undefined;
    const gate = new Promise<void>((r) => (open = r));
    const spy = jest
      .spyOn(service, 'generateUserCode')
      .mockImplementation(async (...args: unknown[]) => {
        if (++waiting === 2) open();
        await gate;
        return realCode(...args);
      });
    const send = (token: string) =>
      http().post('/auth/register/by-invite').send({
        token, name: 'HS Mới', email: 'moi@rv.test', password: 'Test123!',
      });
    const [a, b] = await Promise.all([send('rv-a'), send('rv-b')]);
    spy.mockRestore();
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body).toEqual(b.body);
    expect(await users.countDocuments({ email: 'moi@rv.test' })).toBe(1);
    expect(await invites.countDocuments({ token: /^rv-/, usedAt: { $ne: null } })).toBe(1);
  });

  it('Lỗi 12: finance-overview nhận ngày sai trả 400, không phải 500', async () => {
    for (const q of ['from=T00:00:00.000%2B07:00', 'to=abc', 'from=2026-02-01&to=2026-01-01']) {
      await http().get(`/payments/admin/finance-overview?${q}`).set(as('admin')).expect(400);
    }
  });
});
