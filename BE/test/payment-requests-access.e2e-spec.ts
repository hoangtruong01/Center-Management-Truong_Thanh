import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { ClassEntity, ClassDocument } from '../src/classes/schemas/class.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestDocument,
} from '../src/payment-requests/schemas/student-payment-request.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * GET /payment-requests/:id theo SEC-04: admin xem mọi yêu cầu, HS chỉ của mình,
 * PH chỉ của con (childrenIds hoặc childEmail). GV (kể cả GV dạy HS đó) và người khác: 404.
 */
describe('Payment requests: quyền xem theo id (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const PASSWORD = 'Test123!';
  const http = () => request(app.getHttpServer());
  const view = (who: string, id: string) =>
    http().get(`/payment-requests/${id}`).set({ Authorization: `Bearer ${tokens[who]}` });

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
    const classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));
    const studentReqs = app.get<Model<StudentPaymentRequestDocument>>(
      getModelToken(StudentPaymentRequest.name),
    );

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (key: string, role: UserRole, extra: Record<string, unknown> = {}) => ({
      name: key,
      email: `${key}@pr-access.test`,
      passwordHash,
      role,
      status: UserStatus.Active,
      ...extra,
    });
    for (const u of await users.create([
      mk('admin', UserRole.Admin),
      mk('teacher', UserRole.Teacher),
      mk('studentA', UserRole.Student),
      mk('studentB', UserRole.Student),
    ])) {
      ids[u.name] = u._id.toString();
    }
    for (const u of await users.create([
      // PH liên kết qua childrenIds (admin đặt)
      mk('parentA', UserRole.Parent, { childrenIds: [ids.studentA] }),
      // PH liên kết qua childEmail
      mk('parentB', UserRole.Parent, { childEmail: 'studentB@pr-access.test' }),
      // PH 2 con: childEmail viết HOA (vẫn phải khớp) + childrenIds có cả 1 id không phải HS
      mk('parentTwo', UserRole.Parent, {
        childEmail: '  StudentA@PR-Access.test ',
        childrenIds: [ids.studentB, ids.teacher],
      }),
    ])) {
      ids[u.name] = u._id.toString();
    }

    // GV dạy cả 2 HS: vẫn không được xem yêu cầu học phí
    const cls = await classes.create({
      name: 'Toán 9A',
      teacherId: new Types.ObjectId(ids.teacher),
      studentIds: [new Types.ObjectId(ids.studentA), new Types.ObjectId(ids.studentB)],
    });

    const mkReq = (studentKey: string) => ({
      classPaymentRequestId: new Types.ObjectId(),
      classId: cls._id,
      studentId: new Types.ObjectId(ids[studentKey]),
      studentName: studentKey,
      className: 'Toán 9A',
      title: 'Học phí tháng 1',
      baseAmount: 1_000_000,
      finalAmount: 1_000_000,
    });
    const [reqA, reqB] = await studentReqs.create([mkReq('studentA'), mkReq('studentB')]);
    ids.reqA = reqA._id.toString();
    ids.reqB = reqB._id.toString();

    for (const key of ['admin', 'teacher', 'studentA', 'studentB', 'parentA', 'parentB', 'parentTwo']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@pr-access.test`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('HS xem yêu cầu của mình => 200', async () => {
    const res = await view('studentA', ids.reqA).expect(200);
    expect(res.body._id).toBe(ids.reqA);
  });

  it('HS A đọc yêu cầu của HS B => 404 NOT_FOUND', async () => {
    const res = await view('studentA', ids.reqB).expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });

  it('PH (childrenIds) đọc yêu cầu của con => 200; của HS khác => 404', async () => {
    await view('parentA', ids.reqA).expect(200);
    await view('parentA', ids.reqB).expect(404);
  });

  it('PH (childEmail) đọc yêu cầu của con => 200; của HS khác => 404', async () => {
    await view('parentB', ids.reqB).expect(200);
    await view('parentB', ids.reqA).expect(404);
  });

  it('GV dạy HS đó vẫn => 404', async () => {
    await view('teacher', ids.reqA).expect(404);
  });

  it('admin xem được mọi yêu cầu', async () => {
    await view('admin', ids.reqA).expect(200);
    await view('admin', ids.reqB).expect(200);
  });

  it('không có quyền và không tồn tại trả cùng một 404', async () => {
    const forbidden = await view('studentA', ids.reqB).expect(404);
    const missing = await view('studentA', new Types.ObjectId().toString()).expect(404);
    expect(forbidden.body).toEqual(missing.body);
  });

  describe('GET /payment-requests/my-children', () => {
    type ChildRow = { studentId: string; studentName: string; requests: Array<{ _id: string }> };
    const children = async (who: string): Promise<ChildRow[]> =>
      (
        await http()
          .get('/payment-requests/my-children')
          .set({ Authorization: `Bearer ${tokens[who]}` })
          .expect(200)
      ).body;

    it('PH qua childrenIds thấy con (trước đây rỗng vì chỉ tìm theo childEmail)', async () => {
      const rows = await children('parentA');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ studentId: ids.studentA, studentName: 'studentA' });
      expect(rows[0].requests.map((r) => r._id)).toEqual([ids.reqA]);
    });

    it('PH qua childEmail thấy con, không thấy HS khác', async () => {
      const rows = await children('parentB');
      expect(rows.map((r) => r.studentId)).toEqual([ids.studentB]);
      expect(rows[0].requests.map((r) => r._id)).toEqual([ids.reqB]);
    });

    it('PH 2 con: thấy cả 2, con qua childEmail (khác hoa thường) đứng trước; id không phải HS bị bỏ', async () => {
      const rows = await children('parentTwo');
      expect(rows.map((r) => r.studentId)).toEqual([ids.studentA, ids.studentB]);
      expect(rows[0].requests.map((r) => r._id)).toEqual([ids.reqA]);
      expect(rows[1].requests.map((r) => r._id)).toEqual([ids.reqB]);
    });

    it('HS hoặc GV gọi => 403 (chỉ PH)', async () => {
      await http()
        .get('/payment-requests/my-children')
        .set({ Authorization: `Bearer ${tokens.studentA}` })
        .expect(403);
      await http()
        .get('/payment-requests/my-children')
        .set({ Authorization: `Bearer ${tokens.teacher}` })
        .expect(403);
    });
  });

  it('chưa đăng nhập => 401', async () => {
    await http().get(`/payment-requests/${ids.reqA}`).expect(401);
  });
});
