/**
 * FIN-03: chống tạo trùng khoản thu (một khoản hiệu lực mỗi lớp mỗi kỳ), số tiền nguyên,
 * ghi không để lại khoản HS mồ côi, Idempotency-Key, và script backfill kỳ thu cho dữ liệu cũ.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import { Db } from 'mongodb';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { ClassEntity } from '../src/classes/schemas/class.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import {
  ClassPaymentRequest,
  ClassPaymentRequestDocument,
  ClassPaymentRequestStatus,
} from '../src/payment-requests/schemas/class-payment-request.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestDocument,
} from '../src/payment-requests/schemas/student-payment-request.schema';
import { runBackfillPeriod } from '../src/scripts/payment-requests-backfill-period';

describe('FIN-03: tạo khoản thu không trùng kỳ (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let classes: Model<unknown>;
  let classReqs: Model<ClassPaymentRequestDocument>;
  let studentReqs: Model<StudentPaymentRequestDocument>;
  let studentId: Types.ObjectId;
  let adminToken: string;

  const http = () => request(app.getHttpServer());
  const create = (body: Record<string, unknown>, key?: string) => {
    const req = http()
      .post('/payment-requests/class')
      .set('Authorization', `Bearer ${adminToken}`);
    if (key) req.set('Idempotency-Key', key);
    return req.send({ title: 'Học phí', amount: 500_000, ...body });
  };
  const newClass = async (withStudents = true) => {
    const c = (await classes.create({
      name: `Lớp ${new Types.ObjectId().toString().slice(-4)}`,
      teacherId: new Types.ObjectId(),
      studentIds: withStudents ? [studentId] : [],
    })) as { _id: Types.ObjectId };
    return c._id.toString();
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
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    classes = app.get(getModelToken(ClassEntity.name));
    classReqs = app.get(getModelToken(ClassPaymentRequest.name));
    studentReqs = app.get(getModelToken(StudentPaymentRequest.name));
    // Unique index phải có trước khi test gửi song song.
    await classReqs.syncIndexes();

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const passwordHash = await bcrypt.hash('Test123!', 10);
    const [, student] = await users.create([
      {
        name: 'Admin',
        email: 'admin@fin03.test',
        passwordHash,
        role: UserRole.Admin,
        status: UserStatus.Active,
      },
      {
        name: 'HS',
        email: 'hs@fin03.test',
        passwordHash,
        role: UserRole.Student,
        status: UserStatus.Active,
      },
    ]);
    studentId = student._id as Types.ObjectId;
    const login = await http()
      .post('/auth/login')
      .send({ email: 'admin@fin03.test', password: 'Test123!' });
    adminToken = login.body.accessToken;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('2 request song song cùng lớp, cùng kỳ: 1 thành công, 1 nhận 409; không có khoản HS mồ côi', async () => {
    const classId = await newClass();
    const [a, b] = await Promise.all([
      create({ classId, periodKey: '2027-01' }),
      create({ classId, periodKey: '2027-01' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const conflict = a.status === 409 ? a : b;
    expect(conflict.body.code).toBe('PAYMENT_REQUEST_DUPLICATE_PERIOD');

    const reqs = await classReqs.find({ classId }).lean();
    expect(reqs).toHaveLength(1);
    const students = await studentReqs.find({ classId }).lean();
    expect(students).toHaveLength(1);
    expect(String(students[0].classPaymentRequestId)).toBe(String(reqs[0]._id));
  });

  it('amount lẻ (100000.5) hoặc dưới 1.000đ trả 400', async () => {
    const classId = await newClass();
    await create({ classId, amount: 100000.5 }).expect(400);
    await create({ classId, amount: 999 }).expect(400);
    await create({ classId, amount: 1_000_000_001 }).expect(400);
  });

  it('không truyền amount và lớp không có học phí hợp lệ: 400 CLASS_FEE_INVALID', async () => {
    const classId = await newClass();
    const res = await http()
      .post('/payment-requests/class')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classId, title: 'Học phí' })
      .expect(400);
    expect(res.body.code).toBe('CLASS_FEE_INVALID');
  });

  it('lớp không có học sinh: 400 CLASS_HAS_NO_STUDENTS, không tạo bản ghi', async () => {
    const classId = await newClass(false);
    const res = await create({ classId }).expect(400);
    expect(res.body.code).toBe('CLASS_HAS_NO_STUDENTS');
    expect(await classReqs.countDocuments({ classId })).toBe(0);
  });

  it('huỷ rồi tạo lại cùng kỳ thì thành công', async () => {
    const classId = await newClass();
    const first = await create({ classId, periodKey: 'HK1-2027' }).expect(201);
    const id = first.body.classRequest._id as string;
    await create({ classId, periodKey: 'HK1-2027' }).expect(409);
    await http()
      .delete(`/payment-requests/class/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Tạo nhầm số tiền' })
      .expect(200);
    const cancelled = await classReqs.findById(id).lean();
    expect(cancelled!.periodKey).toBe('HK1-2027');
    expect(cancelled!.activePeriodKey).toBeUndefined();
    await create({ classId, periodKey: 'HK1-2027' }).expect(201);
  });

  it('không gửi periodKey: mặc định YYYY-MM theo hạn nộp (giờ VN)', async () => {
    const classId = await newClass();
    // 17:30 UTC ngày 31/1 = 00:30 ngày 1/2 giờ VN → kỳ 2027-02.
    const res = await create({
      classId,
      dueDate: '2027-01-31T17:30:00.000Z',
    }).expect(201);
    expect(res.body.classRequest.periodKey).toBe('2027-02');
    // Cùng kỳ mặc định → 409, khác kỳ → được.
    await create({ classId, dueDate: '2027-02-15T00:00:00.000Z' }).expect(409);
    await create({ classId, periodKey: '2027-03' }).expect(201);
  });

  it('cùng Idempotency-Key trong 10 phút: trả lại khoản đã tạo, không tạo thêm', async () => {
    const classId = await newClass();
    const r1 = await create({ classId, periodKey: '2027-05' }, 'key-abc').expect(201);
    const r2 = await create({ classId, periodKey: '2027-05' }, 'key-abc').expect(201);
    expect(r2.body.classRequest._id).toBe(r1.body.classRequest._id);
    expect(await classReqs.countDocuments({ classId })).toBe(1);
  });

  it('script backfill: chạy thử không ghi; ghi thật gán kỳ, giữ 1 khoản mỗi nhóm trùng và báo nhóm trùng', async () => {
    const classId = new Types.ObjectId();
    const base = {
      classId,
      title: 'Cũ',
      amount: 100_000,
      createdBy: new Types.ObjectId(),
      className: 'Lớp cũ',
    };
    // Dữ liệu cũ: chưa có periodKey. 2 khoản chưa huỷ cùng tháng 1/2026 (giờ VN), 1 khoản đã huỷ.
    const coll = classReqs.collection;
    const t1 = new Date('2026-01-05T03:00:00.000Z');
    const t2 = new Date('2026-01-20T03:00:00.000Z');
    const ins = await coll.insertMany([
      { ...base, status: ClassPaymentRequestStatus.ACTIVE, createdAt: t1 },
      { ...base, status: ClassPaymentRequestStatus.ACTIVE, createdAt: t2 },
      { ...base, status: ClassPaymentRequestStatus.CANCELLED, createdAt: t2 },
    ]);
    const [oldest, newer, cancelled] = Object.values(ins.insertedIds);
    const db = coll.conn.db as unknown as Db;

    const dry = await runBackfillPeriod(db, { apply: false });
    expect(dry.summary.written).toBe(0);
    expect(await coll.countDocuments({ classId, periodKey: { $exists: true } })).toBe(0);
    const group = dry.duplicates.find((d) => d.classId === String(classId));
    expect(group?.kept.id).toBe(String(oldest));
    expect(group?.others.map((o) => o.id)).toEqual([String(newer)]);

    await runBackfillPeriod(db, { apply: true });
    const docs = await coll.find({ classId }).toArray();
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    expect(byId.get(String(oldest))).toMatchObject({
      periodKey: '2026-01',
      activePeriodKey: '2026-01',
    });
    expect(byId.get(String(newer))!.periodKey).toBe('2026-01');
    expect(byId.get(String(newer))!.activePeriodKey).toBeUndefined();
    expect(byId.get(String(cancelled))!.activePeriodKey).toBeUndefined();

    // Index unique tạo được sau backfill; chạy lại không còn gì để ghi.
    await classReqs.syncIndexes();
    const again = await runBackfillPeriod(db, { apply: true });
    expect(again.summary.written).toBe(0);
  });
});
