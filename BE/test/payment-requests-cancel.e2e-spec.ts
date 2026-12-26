/**
 * FIN-01: huỷ khoản thu của lớp là dứt điểm.
 * - Giao dịch đang mở (PayOS, tiền mặt chờ) bị đóng, link PayOS bị huỷ.
 * - Tiền vẫn về qua link cũ: giao dịch ghi nhận nhưng gắn cờ đối soát, khoản vẫn CANCELLED.
 * - Lưu ai huỷ, lúc nào, lý do. Huỷ lần 2 trả 409.
 */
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
import { PayosGateway } from '../src/payments/gateways/payos.gateway';
import {
  ClassPaymentRequest,
  ClassPaymentRequestDocument,
  ClassPaymentRequestStatus,
} from '../src/payment-requests/schemas/class-payment-request.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestDocument,
  StudentPaymentRequestStatus,
} from '../src/payment-requests/schemas/student-payment-request.schema';
import { PaymentRequestsService } from '../src/payment-requests/payment-requests.service';

describe('FIN-01: huỷ khoản thu chặn mọi thanh toán sau huỷ (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let payments: Model<PaymentDocument>;
  let classReqs: Model<ClassPaymentRequestDocument>;
  let studentReqs: Model<StudentPaymentRequestDocument>;
  let admin: UserDocument;
  let student: UserDocument;
  let adminToken: string;
  let signer: PayOS;
  let cancelLink: jest.SpyInstance;

  const CHECKSUM_KEY = 'fin01-checksum-key';
  const AMOUNT = 1_000_000;
  const http = () => request(app.getHttpServer());
  const asAdmin = { Authorization: '' };
  let orderSeq = 1767000000000000;

  /** Khoản lớp với 2 khoản HS đang chờ (A có giao dịch PayOS mở, B có tiền mặt chờ) + 1 khoản đã trả. */
  const seed = async () => {
    const classId = new Types.ObjectId();
    const classReq = await classReqs.create({
      classId,
      title: 'Học phí tháng 1',
      amount: AMOUNT,
      createdBy: admin._id,
      className: 'Toán 9A',
      status: ClassPaymentRequestStatus.ACTIVE,
    });
    const base = {
      classPaymentRequestId: classReq._id,
      classId,
      studentName: 'HS',
      className: 'Toán 9A',
      title: 'Học phí tháng 1',
      baseAmount: AMOUNT,
      finalAmount: AMOUNT,
    };
    const [reqA, reqB, reqPaid] = await studentReqs.create([
      { ...base, studentId: student._id },
      { ...base, studentId: new Types.ObjectId() },
      {
        ...base,
        studentId: new Types.ObjectId(),
        status: StudentPaymentRequestStatus.PAID,
      },
    ]);
    orderSeq += 1;
    const payos = await payments.create({
      requestIds: [reqA._id],
      paidBy: student._id,
      studentId: student._id,
      amount: AMOUNT,
      method: PaymentMethod.PAYOS,
      status: PaymentStatus.PENDING,
      vnpTxnRef: `PAYOS_${orderSeq}`,
    });
    const cash = await payments.create({
      requestIds: [reqB._id],
      paidBy: student._id,
      studentId: student._id,
      amount: AMOUNT,
      method: PaymentMethod.CASH,
      status: PaymentStatus.PENDING_CASH,
    });
    return { classReq, reqA, reqB, reqPaid, payos, cash, orderCode: orderSeq };
  };

  async function signedWebhook(orderCode: number, amount: number) {
    const data = {
      orderCode,
      amount,
      description: 'Thanh toan hoc phi',
      accountNumber: '123',
      reference: `FT${orderCode}`,
      transactionDateTime: '2026-12-25 10:00:00',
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

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.PAYOS_CLIENT_ID = 'e2e-client';
    process.env.PAYOS_API_KEY = 'e2e-api-key';
    process.env.PAYOS_CHECKSUM_KEY = CHECKSUM_KEY;

    cancelLink = jest
      .spyOn(PayosGateway.prototype, 'cancelPaymentLink')
      .mockImplementation(async () => undefined);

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
    payments = app.get(getModelToken(Payment.name));
    classReqs = app.get(getModelToken(ClassPaymentRequest.name));
    studentReqs = app.get(getModelToken(StudentPaymentRequest.name));

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const passwordHash = await bcrypt.hash('Test123!', 10);
    [admin, student] = await users.create([
      {
        name: 'Admin',
        email: 'admin@fin01.test',
        passwordHash,
        role: UserRole.Admin,
        status: UserStatus.Active,
      },
      {
        name: 'HS A',
        email: 'hs@fin01.test',
        passwordHash,
        role: UserRole.Student,
        status: UserStatus.Active,
      },
    ]);
    const login = await http()
      .post('/auth/login')
      .send({ email: 'admin@fin01.test', password: 'Test123!' });
    adminToken = login.body.accessToken;
    asAdmin.Authorization = `Bearer ${adminToken}`;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  beforeEach(() => cancelLink.mockClear());

  it('huỷ → webhook thành công qua link cũ: khoản vẫn huỷ, giao dịch success + cần đối soát', async () => {
    const s = await seed();
    const res = await http()
      .delete(`/payment-requests/class/${s.classReq._id.toString()}`)
      .set(asAdmin)
      .send({ reason: 'Lớp nghỉ tháng này' })
      .expect(200);
    expect(res.body).toMatchObject({
      success: true,
      cancelledRequests: 2,
      cancelledPayments: 2,
    });
    expect(cancelLink).toHaveBeenCalledWith(s.orderCode, expect.any(String));

    // Cả giao dịch PayOS và tiền mặt chờ đều đóng.
    expect((await payments.findById(s.payos._id))!.status).toBe(
      PaymentStatus.CANCELLED,
    );
    expect((await payments.findById(s.cash._id))!.status).toBe(
      PaymentStatus.CANCELLED,
    );
    // Khoản đã trả giữ nguyên.
    expect((await studentReqs.findById(s.reqPaid._id))!.status).toBe(
      StudentPaymentRequestStatus.PAID,
    );

    // PayOS đã nhận tiền trước khi link bị huỷ.
    await http()
      .post('/payments/payos/webhook')
      .send(await signedWebhook(s.orderCode, AMOUNT))
      .expect(200);

    const reqA = await studentReqs.findById(s.reqA._id);
    expect(reqA!.status).toBe(StudentPaymentRequestStatus.CANCELLED);
    const pay = await payments.findById(s.payos._id);
    expect(pay!.status).toBe(PaymentStatus.SUCCESS);
    expect(pay!.needsReconciliation).toBe(true);

    const rec = await http()
      .get('/payments/admin/reconciliation')
      .set(asAdmin)
      .expect(200);
    expect(
      (rec.body as Array<{ _id: string }>).map((p) => String(p._id)),
    ).toContain(s.payos._id.toString());
  });

  it('lưu cancelledBy, cancelReason; huỷ lần 2 trả 409', async () => {
    const s = await seed();
    const url = `/payment-requests/class/${s.classReq._id.toString()}`;
    await http()
      .delete(url)
      .set(asAdmin)
      .send({ reason: '  Mở nhầm khoản thu  ' })
      .expect(200);

    const cls = await classReqs.findById(s.classReq._id).lean();
    expect(cls!.status).toBe(ClassPaymentRequestStatus.CANCELLED);
    expect(String(cls!.cancelledBy)).toBe(admin._id.toString());
    expect(cls!.cancelReason).toBe('Mở nhầm khoản thu');
    expect(cls!.cancelledAt).toBeTruthy();
    const reqB = await studentReqs.findById(s.reqB._id).lean();
    expect(reqB!.cancelReason).toBe('Mở nhầm khoản thu');
    expect(String(reqB!.cancelledBy)).toBe(admin._id.toString());

    const again = await http()
      .delete(url)
      .set(asAdmin)
      .send({ reason: 'Huỷ lần nữa' })
      .expect(409);
    expect(again.body.code).toBe('PAYMENT_REQUEST_ALREADY_CANCELLED');
  });

  it('GET /payment-requests/class: mặc định ẩn khoản đã huỷ; includeCancelled=true trả kèm người huỷ, lý do', async () => {
    const s = await seed();
    const id = s.classReq._id.toString();
    await http()
      .delete(`/payment-requests/class/${id}`)
      .set(asAdmin)
      .send({ reason: 'Lớp tạm dừng' })
      .expect(200);

    const plain = await http().get('/payment-requests/class').set(asAdmin).expect(200);
    expect((plain.body as Array<{ _id: string }>).map((r) => r._id)).not.toContain(id);

    const all = await http()
      .get('/payment-requests/class')
      .query({ includeCancelled: 'true' })
      .set(asAdmin)
      .expect(200);
    const row = (all.body as Array<Record<string, unknown>>).find((r) => r._id === id);
    expect(row).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Lớp tạm dừng',
      cancelledBy: { name: 'Admin' },
    });
  });

  it('client cũ gọi DELETE không body: vẫn huỷ, lý do mặc định', async () => {
    const s = await seed();
    await http()
      .delete(`/payment-requests/class/${s.classReq._id.toString()}`)
      .set(asAdmin)
      .expect(200);
    const cls = await classReqs.findById(s.classReq._id).lean();
    expect(cls!.cancelReason).toBe('Không ghi lý do');
  });

  it('lý do ngắn hơn 5 ký tự hoặc dài hơn 500 ký tự trả 400', async () => {
    const s = await seed();
    const url = `/payment-requests/class/${s.classReq._id.toString()}`;
    await http().delete(url).set(asAdmin).send({ reason: 'abc' }).expect(400);
    await http()
      .delete(url)
      .set(asAdmin)
      .send({ reason: 'a'.repeat(501) })
      .expect(400);
  });

  it('không còn khoản chưa thanh toán: 409 NOTHING_TO_CANCEL', async () => {
    const s = await seed();
    await studentReqs.updateMany(
      { classPaymentRequestId: s.classReq._id },
      { $set: { status: StudentPaymentRequestStatus.PAID } },
    );
    const res = await http()
      .delete(`/payment-requests/class/${s.classReq._id.toString()}`)
      .set(asAdmin)
      .send({ reason: 'Không còn gì để huỷ' })
      .expect(409);
    expect(res.body.code).toBe('PAYMENT_REQUEST_NOTHING_TO_CANCEL');
  });

  it('chỉ admin được huỷ', async () => {
    const s = await seed();
    const login = await http()
      .post('/auth/login')
      .send({ email: 'hs@fin01.test', password: 'Test123!' });
    await http()
      .delete(`/payment-requests/class/${s.classReq._id.toString()}`)
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .send({ reason: 'HS tự huỷ' })
      .expect(403);
  });

  it('markAsPaid không bao giờ đổi khoản đã huỷ hoặc đã trả', async () => {
    const s = await seed();
    await studentReqs.updateOne(
      { _id: s.reqB._id },
      { $set: { status: StudentPaymentRequestStatus.CANCELLED } },
    );
    const service = app.get(PaymentRequestsService);
    const result = await service.markAsPaid(
      [s.reqA._id, s.reqB._id, s.reqPaid._id].map((id) => id.toString()),
      new Types.ObjectId(),
    );
    expect(result).toEqual({ settled: 1, unsettled: 2 });
    expect((await studentReqs.findById(s.reqB._id))!.status).toBe(
      StudentPaymentRequestStatus.CANCELLED,
    );
    const paid = await studentReqs.findById(s.reqPaid._id);
    expect(paid!.status).toBe(StudentPaymentRequestStatus.PAID);
    expect(paid!.paymentId ?? null).toBeNull();
  });
});
