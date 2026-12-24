import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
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
 */
describe('Payment requests: từ chối ngoại lệ (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let classReqs: Model<ClassPaymentRequestDocument>;
  let studentReqs: Model<StudentPaymentRequestDocument>;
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

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    for (const [key, role] of [
      ['admin', UserRole.Admin],
      ['teacher', UserRole.Teacher],
    ] as const) {
      await users.create({
        name: key,
        email: `${key}@pr-exception.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
      });
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@pr-exception.test`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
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
});
