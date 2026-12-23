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
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * SEC-04 / BE-02 module classes.
 * Lớp 1: GV A, HS 1, PH 1 (childrenIds). Lớp 2: GV B, HS 2, PH 2 (childEmail).
 * Lớp 3 là dữ liệu cũ: teacherId và studentIds lưu dạng chuỗi (GV B, HS 2).
 */
describe('Classes access (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let classes: Model<ClassDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const PASSWORD = 'Test123!';
  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const idsOf = (body: Array<{ _id: string }>) => body.map((c) => c._id).sort();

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
    classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (key: string, role: UserRole, extra: Record<string, unknown> = {}) => ({
      name: key,
      email: `${key}@cls-test.com`,
      passwordHash,
      role,
      status: UserStatus.Active,
      ...extra,
    });

    const created = await users.create([
      mk('admin', UserRole.Admin),
      mk('teacherA', UserRole.Teacher),
      mk('teacherB', UserRole.Teacher),
      mk('student1', UserRole.Student),
      mk('student2', UserRole.Student),
    ]);
    for (const u of created) ids[u.name] = u._id.toString();
    const parents = await users.create([
      mk('parent1', UserRole.Parent, { childrenIds: [ids.student1] }),
      mk('parent2', UserRole.Parent, { childEmail: 'student2@cls-test.com' }),
    ]);
    for (const u of parents) ids[u.name] = u._id.toString();

    const [c1, c2] = await classes.create([
      {
        name: 'Lớp 1',
        teacherId: new Types.ObjectId(ids.teacherA),
        studentIds: [new Types.ObjectId(ids.student1)],
      },
      {
        name: 'Lớp 2',
        teacherId: new Types.ObjectId(ids.teacherB),
        studentIds: [new Types.ObjectId(ids.student2)],
      },
    ]);
    ids.class1 = c1._id.toString();
    ids.class2 = c2._id.toString();
    // Dữ liệu cũ: ghi thẳng collection để giữ id dạng chuỗi
    const legacy = await classes.collection.insertOne({
      name: 'Lớp 3 (cũ)',
      teacherId: ids.teacherB,
      studentIds: [ids.student2],
      status: 'active',
    } as Record<string, unknown>);
    ids.class3 = legacy.insertedId.toString();

    for (const key of ['admin', 'teacherA', 'teacherB', 'student1', 'student2', 'parent1', 'parent2']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@cls-test.com`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('GET /classes', () => {
    it('admin thấy mọi lớp', async () => {
      const res = await http().get('/classes').set(as('admin')).expect(200);
      expect(idsOf(res.body)).toEqual([ids.class1, ids.class2, ids.class3].sort());
    });

    it('GV chỉ thấy lớp mình dạy, kể cả lớp cũ lưu teacherId dạng chuỗi', async () => {
      const a = await http().get('/classes').set(as('teacherA')).expect(200);
      expect(idsOf(a.body)).toEqual([ids.class1]);
      const b = await http().get('/classes').set(as('teacherB')).expect(200);
      expect(idsOf(b.body)).toEqual([ids.class2, ids.class3].sort());
    });

    it('HS chỉ thấy lớp mình học, kể cả lớp cũ lưu studentIds dạng chuỗi', async () => {
      const s1 = await http().get('/classes').set(as('student1')).expect(200);
      expect(idsOf(s1.body)).toEqual([ids.class1]);
      const s2 = await http().get('/classes').set(as('student2')).expect(200);
      expect(idsOf(s2.body)).toEqual([ids.class2, ids.class3].sort());
    });

    it('PH không truyền studentId: danh sách rỗng', async () => {
      const res = await http().get('/classes').set(as('parent1')).expect(200);
      expect(res.body).toEqual([]);
    });

    it('HS chỉ thấy tên, không thấy email bạn cùng lớp và GV', async () => {
      const res = await http().get('/classes').set(as('student1')).expect(200);
      const cls = res.body[0];
      expect(cls.teacherId).toEqual({ _id: ids.teacherA, name: 'teacherA' });
      expect(cls.studentIds).toEqual([{ _id: ids.student1, name: 'student1' }]);
    });

    it('GV vẫn thấy email học sinh lớp mình', async () => {
      const res = await http().get('/classes').set(as('teacherA')).expect(200);
      expect(res.body[0].studentIds[0].email).toBe('student1@cls-test.com');
    });
  });

  describe('GET /classes?studentId=', () => {
    it.each([
      ['admin', 'student1'],
      ['teacherA', 'student1'],
      ['student1', 'student1'],
      ['parent1', 'student1'],
    ])('%s xem được lớp của %s', async (who, student) => {
      const res = await http().get(`/classes?studentId=${ids[student]}`).set(as(who)).expect(200);
      expect(idsOf(res.body)).toEqual([ids.class1]);
    });

    it.each([
      ['teacherB', 'student1'],
      ['student2', 'student1'],
      ['parent2', 'student1'],
      ['parent1', 'student2'],
    ])('%s không xem được lớp của %s (404)', async (who, student) => {
      await http().get(`/classes?studentId=${ids[student]}`).set(as(who)).expect(404);
    });

    it('PH qua childEmail thấy cả lớp cũ của con', async () => {
      const res = await http().get(`/classes?studentId=${ids.student2}`).set(as('parent2')).expect(200);
      expect(idsOf(res.body)).toEqual([ids.class2, ids.class3].sort());
    });

    it('studentId sai định dạng => 404', async () => {
      await http().get('/classes?studentId=abc').set(as('admin')).expect(404);
    });
  });

  describe('GET /classes/:id', () => {
    it.each(['admin', 'teacherA', 'student1', 'parent1'])('thành viên lớp xem được (%s)', async (who) => {
      const res = await http().get(`/classes/${ids.class1}`).set(as(who)).expect(200);
      expect(res.body._id).toBe(ids.class1);
    });

    it.each(['teacherB', 'student2', 'parent2'])('người ngoài lớp nhận 404 (%s)', async (who) => {
      await http().get(`/classes/${ids.class1}`).set(as(who)).expect(404);
    });

    it('PH xem lớp cũ của con: chỉ thấy tên', async () => {
      const res = await http().get(`/classes/${ids.class3}`).set(as('parent2')).expect(200);
      expect(res.body.studentIds).toEqual([{ _id: ids.student2, name: 'student2' }]);
    });

    it('id sai định dạng hoặc không tồn tại => 404', async () => {
      await http().get('/classes/abc').set(as('admin')).expect(404);
      await http().get(`/classes/${new Types.ObjectId().toString()}`).set(as('admin')).expect(404);
    });
  });

  describe('Ghi danh (admin)', () => {
    it('không ghi danh tài khoản không phải học sinh', async () => {
      await http()
        .post(`/classes/${ids.class1}/students`)
        .set(as('admin'))
        .send({ studentId: ids.parent1 })
        .expect(400);
      await http()
        .post(`/classes/${ids.class1}/students/bulk`)
        .set(as('admin'))
        .send({ studentIds: [ids.student2, ids.teacherB] })
        .expect(400);
      await http()
        .post('/classes')
        .set(as('admin'))
        .send({ name: 'Lớp lỗi', studentIds: [ids.parent2] })
        .expect(400);
    });

    it('id học sinh sai định dạng => 400', async () => {
      await http()
        .post(`/classes/${ids.class1}/students`)
        .set(as('admin'))
        .send({ studentId: 'abc' })
        .expect(400);
    });

    it('ghi danh học sinh hợp lệ', async () => {
      const res = await http()
        .post(`/classes/${ids.class1}/students`)
        .set(as('admin'))
        .send({ studentId: ids.student2 })
        .expect(201);
      expect(res.body.studentIds.map((s: { _id: string }) => s._id)).toContain(ids.student2);
    });

    it('gỡ được học sinh lưu id dạng chuỗi (dữ liệu cũ)', async () => {
      await http()
        .delete(`/classes/${ids.class3}/students/${ids.student2}`)
        .set(as('admin'))
        .expect(200);
      const raw = await classes.collection.findOne({ _id: new Types.ObjectId(ids.class3) });
      expect(raw!.studentIds).toEqual([]);
      const s2 = await http().get('/classes').set(as('student2')).expect(200);
      expect(idsOf(s2.body)).not.toContain(ids.class3);
    });

    it('GV không ghi danh được', async () => {
      await http()
        .post(`/classes/${ids.class1}/students`)
        .set(as('teacherA'))
        .send({ studentId: ids.student2 })
        .expect(403);
    });
  });
});
