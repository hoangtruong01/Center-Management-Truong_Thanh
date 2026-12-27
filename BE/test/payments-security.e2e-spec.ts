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
import {
  ClassPaymentRequest,
  ClassPaymentRequestDocument,
} from '../src/payment-requests/schemas/class-payment-request.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestDocument,
} from '../src/payment-requests/schemas/student-payment-request.schema';
import {
  Notification,
  NotificationDocument,
} from '../src/notifications/schemas/notification.schema';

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
    // Bài thử mã trùng cần unique index đã tạo xong.
    await paymentModel.init();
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

  it('GET /payments/:id: chỉ admin thấy email người trả; HS và PH khác của cùng con chỉ thấy tên', async () => {
    const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    const passwordHash = await bcrypt.hash(password, 10);
    const studentB = (await userModel.findOne({ email: 'b@pay-sec.test' }))!;
    const [payer] = await userModel.create([
      {
        name: 'Parent payer',
        email: 'payer@pay-sec.test',
        passwordHash,
        role: UserRole.Parent,
        status: UserStatus.Active,
        childrenIds: [studentB._id.toString()],
      },
      {
        name: 'Parent other',
        email: 'other-parent@pay-sec.test',
        passwordHash,
        role: UserRole.Parent,
        status: UserStatus.Active,
        childrenIds: [studentB._id.toString()],
      },
    ]);
    const otherParentToken = (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'other-parent@pay-sec.test', password })
    ).body.accessToken as string;

    const p = await paymentModel.create({
      requestIds: [new Types.ObjectId()],
      paidBy: payer._id,
      studentId: studentB._id,
      amount: 300_000,
      method: PaymentMethod.CASH,
      status: PaymentStatus.SUCCESS,
    });
    const view = (token: string) =>
      request(app.getHttpServer())
        .get(`/payments/${p._id.toString()}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

    for (const token of [studentBToken, otherParentToken]) {
      const res = await view(token);
      expect(res.body.paidBy).toMatchObject({ name: 'Parent payer' });
      expect(res.body.paidBy.email).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain('payer@pay-sec.test');
    }

    const asAdmin = await view(adminToken);
    expect(asAdmin.body.paidBy).toMatchObject({
      name: 'Parent payer',
      email: 'payer@pay-sec.test',
    });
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
    // BE-17: phụ huynh liên kết qua childrenIds và qua childEmail (khác hoa thường) đều được báo
    const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    const [parentById, parentByEmail] = await userModel.create([
      {
        name: 'Parent by id',
        email: 'p1@pay-sec.test',
        passwordHash: 'x',
        role: UserRole.Parent,
        status: UserStatus.Active,
        childrenIds: [studentA._id.toString()],
      },
      {
        name: 'Parent by email',
        email: 'p2@pay-sec.test',
        passwordHash: 'x',
        role: UserRole.Parent,
        status: UserStatus.Active,
        childEmail: 'A@Pay-Sec.test',
      },
    ]);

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

    // Đúng 1 thông báo cho mỗi người nhận dù webhook gửi lại 3 lần
    const notificationModel = app.get<Model<NotificationDocument>>(
      getModelToken(Notification.name),
    );
    const notes = await notificationModel
      .find({ dedupeKey: `payment:success:${p._id.toString()}` })
      .lean();
    expect(notes.map((n) => n.userId!.toString()).sort()).toEqual(
      [studentA._id, parentById._id, parentByEmail._id].map(String).sort(),
    );
    expect(notes[0]).toMatchObject({ title: 'Thanh toán thành công', type: 'success' });
    expect(notes[0].body).toContain('1.500.000đ');
    expect(notes.every((n) => n.studentId!.toString() === studentA._id.toString())).toBe(true);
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
      .send({ note: 'Đã hoàn 1.500.000đ', outcome: 'refunded' })
      .expect(201);

    const resolved = await paymentModel.findById(oldPayment._id);
    expect(resolved!.needsReconciliation).toBe(false);
    expect(resolved!.reconciliationResolvedBy).toBeDefined();
  });

  // ---------------- Danh sách admin: lọc ngày / giới hạn ----------------

  it('GET /payments/admin/all: không param trả hết; from/to theo ngày VN; limit lấy mới nhất', async () => {
    // Ghi thẳng qua driver để đặt createdAt (timestamps của mongoose sẽ ghi đè).
    // Mốc ở năm 2020 để không trùng giao dịch các test khác tạo hôm nay.
    const vn = (iso: string) => new Date(`${iso}+07:00`);
    const mk = (createdAt: Date) => ({
      _id: new Types.ObjectId(),
      requestIds: [new Types.ObjectId()],
      paidBy: studentA._id,
      studentId: studentA._id,
      amount: 100_000,
      method: PaymentMethod.CASH,
      status: PaymentStatus.SUCCESS,
      createdAt,
      updatedAt: createdAt,
    });
    const rows = [
      mk(vn('2020-01-09T23:59:00')), // trước khoảng
      mk(vn('2020-01-10T00:00:00')), // đầu ngày 10/1 giờ VN
      mk(vn('2020-01-11T23:59:00')), // cuối ngày 11/1 giờ VN
      mk(vn('2020-01-12T00:00:00')), // sau khoảng
    ];
    await paymentModel.collection.insertMany(rows);
    const list = (query: Record<string, string | number>, token = adminToken) =>
      request(app.getHttpServer())
        .get('/payments/admin/all')
        .query(query)
        .set('Authorization', `Bearer ${token}`);

    const all = await list({}).expect(200);
    expect(all.body).toHaveLength(await paymentModel.countDocuments());

    const ranged = await list({ from: '2020-01-10', to: '2020-01-11' }).expect(200);
    expect(ranged.body.map((p: { _id: string }) => p._id)).toEqual([
      rows[2]._id.toString(),
      rows[1]._id.toString(),
    ]);

    const fromOnly = await list({ from: '2020-01-11', limit: 1000 }).expect(200);
    const fromIds = fromOnly.body.map((p: { _id: string }) => p._id);
    expect(fromIds).toContain(rows[3]._id.toString());
    expect(fromIds).not.toContain(rows[1]._id.toString());

    const newest = await list({ from: '2020-01-01', to: '2020-01-31', limit: 1 }).expect(200);
    expect(newest.body.map((p: { _id: string }) => p._id)).toEqual([rows[3]._id.toString()]);

    const badQueries: Array<Record<string, string | number>> = [
      { from: '2020-01-12', to: '2020-01-10' },
      { from: '2020-02-30' },
      { from: '10/01/2020' },
      { limit: 0 },
      { limit: 'abc' },
      { limit: 100_000 },
    ];
    for (const bad of badQueries) {
      await list(bad).expect(400);
    }
    await list({}, studentAToken).expect(403);
  });

  // ---------------- Legacy data: id lưu dạng chuỗi ----------------

  it('ownership check works even when legacy rows store paidBy/studentId as strings', async () => {
    // paidBy/studentId đang là Mixed trong schema: dữ liệu cũ có thể là chuỗi.
    // Ghi thẳng qua driver để mô phỏng đúng dạng lưu đó.
    const legacyId = new Types.ObjectId();
    await paymentModel.collection.insertOne({
      _id: legacyId,
      requestIds: [new Types.ObjectId()],
      paidBy: studentA._id.toString(),
      studentId: studentA._id.toString(),
      amount: 200_000,
      method: PaymentMethod.CASH,
      status: PaymentStatus.SUCCESS,
    });

    await request(app.getHttpServer())
      .get(`/payments/${legacyId.toString()}`)
      .set('Authorization', `Bearer ${studentAToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/payments/${legacyId.toString()}`)
      .set('Authorization', `Bearer ${studentBToken}`)
      .expect(404);
  });

  // ---------------- Luồng tạo thanh toán thật ----------------

  describe('create flow on real data', () => {
    let classReqModel: Model<ClassPaymentRequestDocument>;
    let studentReqModel: Model<StudentPaymentRequestDocument>;
    let requestId: string;
    let cashPaymentId: string;
    let createLinkSpy: jest.SpyInstance;
    let cancelLinkSpy: jest.SpyInstance;

    beforeAll(async () => {
      classReqModel = app.get(getModelToken(ClassPaymentRequest.name));
      studentReqModel = app.get(getModelToken(StudentPaymentRequest.name));

      const classId = new Types.ObjectId();
      const classReq = await classReqModel.create({
        classId,
        title: 'Học phí tháng 12',
        amount: 1_500_000,
        createdBy: new Types.ObjectId(),
        className: 'Toán 9A',
        classSubject: 'Toán',
      });
      const studentReq = await studentReqModel.create({
        classPaymentRequestId: classReq._id,
        classId,
        studentId: studentA._id,
        studentName: 'Student A',
        className: 'Toán 9A',
        classSubject: 'Toán',
        title: 'Học phí tháng 12',
        baseAmount: 1_500_000,
        finalAmount: 1_500_000,
      });
      requestId = studentReq._id.toString();

      // Không gọi mạng tới PayOS trong test
      createLinkSpy = jest
        .spyOn(PayosGateway.prototype, 'createPayment')
        .mockImplementation(async (params) => ({
          paymentUrl: `https://pay.test/${params.orderCode}`,
          vnpTxnRef: `PAYOS_${params.orderCode}`,
        }));
      cancelLinkSpy = jest
        .spyOn(PayosGateway.prototype, 'cancelPaymentLink')
        .mockImplementation(async () => undefined);
    });

    const create = (method: string, token = studentAToken) =>
      request(app.getHttpServer())
        .post('/payments/create')
        .set('Authorization', `Bearer ${token}`)
        .send({ requestIds: [requestId], method });

    it('student registers a cash payment (PENDING_CASH)', async () => {
      const res = await create('CASH').expect(201);
      cashPaymentId = res.body.paymentId;
      const cash = await paymentModel.findById(cashPaymentId);
      expect(cash!.status).toBe(PaymentStatus.PENDING_CASH);
    });

    it('cannot switch to PayOS (or a 2nd cash) while cash awaits confirmation; cash is untouched', async () => {
      const res = await create('PAYOS').expect(409);
      expect(res.body.message).toContain('tiền mặt');
      await create('CASH').expect(409);

      const cash = await paymentModel.findById(cashPaymentId);
      expect(cash!.status).toBe(PaymentStatus.PENDING_CASH);
      expect(createLinkSpy).not.toHaveBeenCalled();
    });

    it('student cannot cancel a cash request; admin can, exactly once', async () => {
      await request(app.getHttpServer())
        .post(`/payments/cash/${cashPaymentId}/cancel`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({ reason: 'tự huỷ' })
        .expect(403);

      await request(app.getHttpServer())
        .post(`/payments/cash/${cashPaymentId}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Phụ huynh chuyển sang trả online' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/payments/cash/${cashPaymentId}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'lần 2' })
        .expect(409);

      const cash = await paymentModel.findById(cashPaymentId);
      expect(cash!.status).toBe(PaymentStatus.CANCELLED);

      // BE-17: người tạo yêu cầu (cũng là học sinh) nhận đúng 1 thông báo kèm lý do
      const notificationModel = app.get<Model<NotificationDocument>>(
        getModelToken(Notification.name),
      );
      const notes = await notificationModel
        .find({ dedupeKey: `payment:cash-cancelled:${cashPaymentId}` })
        .lean();
      expect(notes).toHaveLength(1);
      expect(notes[0].userId!.toString()).toBe(studentA._id.toString());
      expect(notes[0].body).toMatch(
        /^Yêu cầu nộp tiền mặt [\d.]+đ đã được trung tâm huỷ\. Lý do: Phụ huynh chuyển sang trả online\. Bạn có thể thanh toán lại\.$/,
      );
    });

    it('a colliding orderCode is retried with a new one (real unique index)', async () => {
      // Có sẵn giao dịch khác đang giữ mã 777 → lần sinh đầu sẽ đụng E11000
      await createPendingPayos();
      await paymentModel.updateOne(
        { vnpTxnRef: `PAYOS_${orderSeq}` },
        { $set: { vnpTxnRef: 'PAYOS_777' } },
      );
      const codeSpy = jest
        .spyOn(PayosGateway, 'generateOrderCode')
        .mockReturnValueOnce(777)
        .mockReturnValueOnce(888);

      try {
        const res = await create('PAYOS').expect(201);
        expect(res.body.vnpTxnRef).toBe('PAYOS_888');
        expect(createLinkSpy).toHaveBeenCalledWith(
          expect.objectContaining({ orderCode: 888 }),
        );
        const created = await paymentModel.findById(res.body.paymentId);
        expect(created!.status).toBe(PaymentStatus.PENDING);
        expect(created!.vnpTxnRef).toBe('PAYOS_888');
      } finally {
        codeSpy.mockRestore();
      }
    });

    it('a new PayOS attempt cancels the previous unpaid link on PayOS and in DB', async () => {
      const res = await create('PAYOS').expect(201);

      expect(cancelLinkSpy).toHaveBeenCalledWith(888, expect.any(String));
      const previous = await paymentModel.findOne({ vnpTxnRef: 'PAYOS_888' });
      expect(previous!.status).toBe(PaymentStatus.CANCELLED);

      const open = await paymentModel.countDocuments({
        requestIds: new Types.ObjectId(requestId),
        status: { $in: ['init', 'pending', 'pending_cash'] },
      });
      expect(open).toBe(1);
      expect(res.body.paymentId).toBeDefined();
    });
  });
});
