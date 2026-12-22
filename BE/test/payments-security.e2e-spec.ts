import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { PayOS } from '@payos/node';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import {
  Payment,
  PaymentDocument,
  PaymentMethod,
  PaymentStatus,
} from '../src/payments/schemas/payment.schema';
import {
  PaymentTransaction,
  PaymentTransactionDocument,
} from '../src/payments/schemas/payment-transaction.schema';
import { PayosGateway } from '../src/payments/gateways/payos.gateway';

/**
 * SEC-01: kiểm tra các đường gian lận thanh toán qua HTTP thật.
 */
describe('Payments security (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let paymentModel: Model<PaymentDocument>;
  let txModel: Model<PaymentTransactionDocument>;
  let studentA: UserDocument;
  let studentAToken: string;
  let studentBToken: string;
  let adminToken: string;
  let signer: PayOS;

  const CHECKSUM_KEY = 'e2e-checksum-key';
  const password = 'Test123!';

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.PAYOS_CLIENT_ID = 'e2e-client';
    process.env.PAYOS_API_KEY = 'e2e-api-key';
    process.env.PAYOS_CHECKSUM_KEY = CHECKSUM_KEY;
    delete process.env.ENABLE_FAKE_PAYMENT;

    // Không gọi mạng tới PayOS trong test: giả lập PayOS báo "chưa thanh toán"
    jest
      .spyOn(PayosGateway.prototype, 'getPaymentLink')
      .mockImplementation(async (orderCode: number) => ({
        id: 'link',
        orderCode,
        amount: 1_500_000,
        amountPaid: 0,
        amountRemaining: 1_500_000,
        status: 'PENDING',
        createdAt: new Date().toISOString(),
        transactions: [],
        cancellationReason: null,
        canceledAt: null,
      }));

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

    signer = new PayOS({
      clientId: 'e2e-client',
      apiKey: 'e2e-api-key',
      checksumKey: CHECKSUM_KEY,
    });

    const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    paymentModel = app.get<Model<PaymentDocument>>(getModelToken(Payment.name));
    txModel = app.get<Model<PaymentTransactionDocument>>(
      getModelToken(PaymentTransaction.name),
    );

    const passwordHash = await bcrypt.hash(password, 10);
    [studentA] = await userModel.create([
      {
        name: 'Student A',
        email: 'a@pay-sec.test',
        passwordHash,
        role: UserRole.Student,
        status: UserStatus.Active,
      },
      {
        name: 'Student B',
        email: 'b@pay-sec.test',
        passwordHash,
        role: UserRole.Student,
        status: UserStatus.Active,
      },
      {
        name: 'Admin',
        email: 'admin@pay-sec.test',
        passwordHash,
        role: UserRole.Admin,
        status: UserStatus.Active,
      },
    ]);

    const login = async (email: string) =>
      (
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email, password })
      ).body.accessToken as string;

    studentAToken = await login('a@pay-sec.test');
    studentBToken = await login('b@pay-sec.test');
    adminToken = await login('admin@pay-sec.test');
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  let orderSeq = 1766000000000000;
  async function createPendingPayos(amount = 1_500_000) {
    orderSeq += 1;
    return paymentModel.create({
      requestIds: [new Types.ObjectId()],
      paidBy: studentA._id,
      studentId: studentA._id,
      amount,
      method: PaymentMethod.PAYOS,
      status: PaymentStatus.PENDING,
      vnpTxnRef: `PAYOS_${orderSeq}`,
    });
  }

  async function signedWebhook(orderCode: number, amount: number) {
    const data = {
      orderCode,
      amount,
      description: 'Thanh toan hoc phi',
      accountNumber: '123',
      reference: `FT${orderCode}`,
      transactionDateTime: '2026-12-22 10:00:00',
      currency: 'VND',
      paymentLinkId: 'link',
      code: '00',
      desc: 'success',
      counterAccountBankId: '',
      counterAccountBankName: '',
      counterAccountName: '',
      counterAccountNumber: '',
      virtualAccountName: '',
      virtualAccountNumber: '',
    };
    const signature = await signer.crypto.createSignatureFromObj(
      data,
      CHECKSUM_KEY,
    );
    return { code: '00', desc: 'success', success: true, data, signature };
  }

  const orderCodeOf = (p: PaymentDocument) =>
    Number(p.vnpTxnRef!.replace('PAYOS_', ''));

  // ---------------- FAKE gateway ----------------

  it('POST /payments/fake/callback requires authentication', async () => {
    await request(app.getHttpServer())
      .post('/payments/fake/callback')
      .send({ paymentId: new Types.ObjectId().toString(), status: 'SUCCESS' })
      .expect(401);
  });

  it('POST /payments/fake/callback is disabled when ENABLE_FAKE_PAYMENT is off', async () => {
    const fake = await paymentModel.create({
      requestIds: [new Types.ObjectId()],
      paidBy: studentA._id,
      studentId: studentA._id,
      amount: 1000,
      method: PaymentMethod.FAKE,
      status: PaymentStatus.PENDING,
    });

    await request(app.getHttpServer())
      .post('/payments/fake/callback')
      .set('Authorization', `Bearer ${studentAToken}`)
      .send({ paymentId: fake._id.toString(), status: 'SUCCESS' })
      .expect(404);

    const after = await paymentModel.findById(fake._id);
    expect(after!.status).toBe(PaymentStatus.PENDING);
  });

  it('POST /payments/create rejects method FAKE and unknown methods', async () => {
    const body = { requestIds: [new Types.ObjectId().toString()] };
    await request(app.getHttpServer())
      .post('/payments/create')
      .set('Authorization', `Bearer ${studentAToken}`)
      .send({ ...body, method: 'FAKE' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/payments/create')
      .set('Authorization', `Bearer ${studentAToken}`)
      .send({ ...body, method: 'SCHOLARSHIP' })
      .expect(400);
  });

  // ---------------- IDOR ----------------

  it('GET /payments/:id hides another student payment (404) but shows the owner', async () => {
    const p = await createPendingPayos();

    await request(app.getHttpServer())
      .get(`/payments/${p._id.toString()}`)
      .set('Authorization', `Bearer ${studentBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .get(`/payments/${p._id.toString()}`)
      .set('Authorization', `Bearer ${studentAToken}`)
      .expect(200);
  });

  // ---------------- Return URL ----------------

  it('GET /payments/payos/return does not trust status=PAID in the query', async () => {
    const p = await createPendingPayos();

    const res = await request(app.getHttpServer())
      .get('/payments/payos/return')
      .query({ orderCode: orderCodeOf(p), status: 'PAID', code: '00' })
      .expect(302);

    expect(res.headers.location).toContain('success=false');
    const after = await paymentModel.findById(p._id);
    expect(after!.status).toBe(PaymentStatus.PENDING);
  });

  it('GET /payments/payos/return does not trust cancel=true in the query', async () => {
    const p = await createPendingPayos();

    await request(app.getHttpServer())
      .get('/payments/payos/return')
      .query({ orderCode: orderCodeOf(p), cancel: 'true' })
      .expect(302);

    const after = await paymentModel.findById(p._id);
    expect(after!.status).toBe(PaymentStatus.PENDING);
  });

  // ---------------- Webhook ----------------

  it('POST /payments/payos/webhook rejects a forged signature', async () => {
    const p = await createPendingPayos();
    const body = await signedWebhook(orderCodeOf(p), p.amount);
    body.signature = 'f'.repeat(64);

    await request(app.getHttpServer())
      .post('/payments/payos/webhook')
      .send(body)
      .expect(400);

    const after = await paymentModel.findById(p._id);
    expect(after!.status).toBe(PaymentStatus.PENDING);
  });

  it('POST /payments/payos/webhook rejects tampered data (amount changed after signing)', async () => {
    const p = await createPendingPayos();
    const body = await signedWebhook(orderCodeOf(p), p.amount);
    body.data.amount = 1;

    await request(app.getHttpServer())
      .post('/payments/payos/webhook')
      .send(body)
      .expect(400);
  });

  it('POST /payments/payos/webhook does not mark paid when signed amount differs from the payment', async () => {
    const p = await createPendingPayos(1_500_000);
    const body = await signedWebhook(orderCodeOf(p), 10_000);

    await request(app.getHttpServer())
      .post('/payments/payos/webhook')
      .send(body)
      .expect(200);

    const after = await paymentModel.findById(p._id);
    expect(after!.status).toBe(PaymentStatus.PENDING);
  });

  it('a valid webhook marks paid exactly once, even when replayed', async () => {
    const p = await createPendingPayos();
    const body = await signedWebhook(orderCodeOf(p), p.amount);

    const first = await request(app.getHttpServer())
      .post('/payments/payos/webhook')
      .send(body)
      .expect(200);
    expect(first.body.message).toBe('Payment confirmed');

    const replays = await Promise.all(
      [1, 2, 3].map(() =>
        request(app.getHttpServer()).post('/payments/payos/webhook').send(body),
      ),
    );
    replays.forEach((r) => expect(r.status).toBe(200));

    const after = await paymentModel.findById(p._id);
    expect(after!.status).toBe(PaymentStatus.SUCCESS);
    expect(after!.vnpTransactionNo).toBe(`FT${orderCodeOf(p)}`);

    const successLogs = await txModel.countDocuments({
      paymentId: p._id,
      message: 'PayOS Webhook: SUCCESS',
    });
    expect(successLogs).toBe(1);
  });

  it('concurrent valid webhooks produce a single SUCCESS transition', async () => {
    const p = await createPendingPayos();
    const body = await signedWebhook(orderCodeOf(p), p.amount);

    await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app.getHttpServer()).post('/payments/payos/webhook').send(body),
      ),
    );

    const successLogs = await txModel.countDocuments({
      paymentId: p._id,
      message: 'PayOS Webhook: SUCCESS',
    });
    expect(successLogs).toBe(1);
  });

  // ---------------- Reconciliation ----------------

  it('paying an old (cancelled) link after a new one was paid: money recorded, flagged, admin can resolve', async () => {
    const requestId = new Types.ObjectId();
    orderSeq += 1;
    const oldPayment = await paymentModel.create({
      requestIds: [requestId],
      paidBy: studentA._id,
      studentId: studentA._id,
      amount: 1_500_000,
      method: PaymentMethod.PAYOS,
      status: PaymentStatus.CANCELLED,
      failReason: 'Thay thế bởi giao dịch mới',
      vnpTxnRef: `PAYOS_${orderSeq}`,
    });
    orderSeq += 1;
    const newPayment = await paymentModel.create({
      requestIds: [requestId],
      paidBy: studentA._id,
      studentId: studentA._id,
      amount: 1_500_000,
      method: PaymentMethod.PAYOS,
      status: PaymentStatus.PENDING,
      vnpTxnRef: `PAYOS_${orderSeq}`,
    });

    // 1. Link mới được trả trước: bình thường, không gắn cờ
    await request(app.getHttpServer())
      .post('/payments/payos/webhook')
      .send(await signedWebhook(orderCodeOf(newPayment), 1_500_000))
      .expect(200);

    // 2. Người dùng lại trả bằng QR cũ: tiền thật đã vào, không được bỏ qua
    await request(app.getHttpServer())
      .post('/payments/payos/webhook')
      .send(await signedWebhook(orderCodeOf(oldPayment), 1_500_000))
      .expect(200);

    const oldAfter = await paymentModel.findById(oldPayment._id);
    const newAfter = await paymentModel.findById(newPayment._id);
    expect(oldAfter!.status).toBe(PaymentStatus.SUCCESS);
    expect(oldAfter!.needsReconciliation).toBe(true);
    expect(newAfter!.status).toBe(PaymentStatus.SUCCESS);
    expect(newAfter!.needsReconciliation).toBe(false);

    // 3. Học sinh không xem được danh sách đối soát; admin thì thấy
    await request(app.getHttpServer())
      .get('/payments/admin/reconciliation')
      .set('Authorization', `Bearer ${studentAToken}`)
      .expect(403);

    const list = await request(app.getHttpServer())
      .get('/payments/admin/reconciliation')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const ids = (list.body as Array<{ _id: string }>).map((p) => p._id);
    expect(ids).toContain(oldPayment._id.toString());
    expect(ids).not.toContain(newPayment._id.toString());

    // 4. Admin xử lý xong (đã hoàn tiền) thì gỡ cờ, có ghi người xử lý
    await request(app.getHttpServer())
      .post(
        `/payments/admin/${oldPayment._id.toString()}/reconciliation/resolve`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ note: 'Đã hoàn 1.500.000đ' })
      .expect(201);

    const resolved = await paymentModel.findById(oldPayment._id);
    expect(resolved!.needsReconciliation).toBe(false);
    expect(resolved!.reconciliationResolvedBy).toBeDefined();
  });
});
