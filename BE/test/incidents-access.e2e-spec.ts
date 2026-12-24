import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { IncidentStatus, IncidentType } from '../src/incidents/schemas/incident.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * GET /incidents/:id theo SEC-04: admin xem mọi sự cố, người báo chỉ xem của mình,
 * người khác (HS khác, PH, GV) nhận cùng 404 như sự cố không tồn tại.
 * PATCH/DELETE chỉ admin; id sai định dạng trả 404 thay vì 500.
 */
describe('Incidents: quyền xem theo id (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const tokens: Record<string, string> = {};
  const PASSWORD = 'Test123!';
  const NOT_FOUND = { statusCode: 404, code: 'NOT_FOUND', message: 'Không tìm thấy dữ liệu' };
  let incidentId: string;
  const http = () => request(app.getHttpServer());
  const auth = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const view = (who: string, id: string) => http().get(`/incidents/${id}`).set(auth(who));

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
    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (key: string, role: UserRole) => ({
      name: key,
      email: `${key}@inc-access.test`,
      passwordHash,
      role,
      status: UserStatus.Active,
    });
    await users.create([
      mk('admin', UserRole.Admin),
      mk('teacher', UserRole.Teacher),
      mk('student1', UserRole.Student),
      mk('student2', UserRole.Student),
      mk('parent', UserRole.Parent),
    ]);

    for (const key of ['admin', 'teacher', 'student1', 'student2', 'parent']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@inc-access.test`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }

    const created = await http()
      .post('/incidents')
      .set(auth('student1'))
      .send({ type: IncidentType.BugError, description: 'Không mở được bài tập' })
      .expect(201);
    incidentId = created.body._id;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('người báo xem được sự cố của mình', async () => {
    const res = await view('student1', incidentId).expect(200);
    expect(res.body._id).toBe(incidentId);
  });

  it('HS khác, PH, GV nhận 404 giống hệt sự cố không tồn tại', async () => {
    const missing = await view('student2', new Types.ObjectId().toString()).expect(404);
    expect(missing.body).toMatchObject(NOT_FOUND);
    for (const who of ['student2', 'parent', 'teacher']) {
      const res = await view(who, incidentId).expect(404);
      expect(res.body).toEqual(missing.body);
      expect(JSON.stringify(res.body)).not.toContain('student1@inc-access.test');
    }
  });

  it('id sai định dạng trả 404, không phải 500', async () => {
    for (const who of ['student1', 'admin']) {
      const res = await view(who, 'abc').expect(404);
      expect(res.body).toMatchObject(NOT_FOUND);
    }
  });

  it('admin lọc GET /incidents?reporterId: id sai định dạng → 400, id hợp lệ → lọc đúng', async () => {
    const bad = await http()
      .get('/incidents')
      .query({ reporterId: 'abc' })
      .set(auth('admin'))
      .expect(400);
    expect(bad.body.message).toBe('reporterId không hợp lệ');

    const owner = await view('student1', incidentId).expect(200);
    const reporterId = owner.body.reporterId?._id ?? owner.body.reporterId;
    const mine = await http()
      .get('/incidents')
      .query({ reporterId })
      .set(auth('admin'))
      .expect(200);
    expect(mine.body.map((i: { _id: string }) => i._id)).toEqual([incidentId]);

    const nobody = await http()
      .get('/incidents')
      .query({ reporterId: new Types.ObjectId().toString() })
      .set(auth('admin'))
      .expect(200);
    expect(nobody.body).toEqual([]);
  });

  it('PATCH/DELETE: không phải admin bị 403; admin với id sai nhận 404', async () => {
    for (const who of ['student1', 'teacher', 'parent']) {
      await http()
        .patch(`/incidents/${incidentId}`)
        .set(auth(who))
        .send({ status: IncidentStatus.Resolved })
        .expect(403);
      await http().delete(`/incidents/${incidentId}`).set(auth(who)).expect(403);
    }
    const patchBad = await http()
      .patch('/incidents/abc')
      .set(auth('admin'))
      .send({ status: IncidentStatus.Resolved })
      .expect(404);
    expect(patchBad.body).toMatchObject(NOT_FOUND);
    const delBad = await http().delete('/incidents/abc').set(auth('admin')).expect(404);
    expect(delBad.body).toMatchObject(NOT_FOUND);
  });

  it('sau khi admin xử lý: admin thấy email người xử lý, người báo chỉ thấy tên', async () => {
    await http()
      .patch(`/incidents/${incidentId}`)
      .set(auth('admin'))
      .send({ status: IncidentStatus.Resolved, adminNote: 'Đã sửa' })
      .expect(200);

    const asAdmin = await view('admin', incidentId).expect(200);
    expect(asAdmin.body.resolvedBy).toMatchObject({ name: 'admin', email: 'admin@inc-access.test' });

    const asOwner = await view('student1', incidentId).expect(200);
    expect(asOwner.body.resolvedBy).toEqual({ _id: expect.any(String), name: 'admin' });
    expect(JSON.stringify(asOwner.body)).not.toContain('admin@inc-access.test');

    const mine = await http().get('/incidents/my-incidents').set(auth('student1')).expect(200);
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0].resolvedBy).toEqual({ _id: expect.any(String), name: 'admin' });
    expect(JSON.stringify(mine.body)).not.toContain('admin@inc-access.test');
  });
});
