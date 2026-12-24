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
  Assignment,
  AssignmentDocument,
  AssignmentType,
} from '../src/assignments/schemas/assignment.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * SEC-04: bài tập và bài nộp chỉ người liên quan được xem.
 * Hai lớp tách biệt: lớp 1 (GV A, HS 1, PH 1 qua childrenIds), lớp 2 (GV B, HS 2, PH 2 qua childEmail).
 */
describe('Submissions & assignments access (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const PASSWORD = 'Test123!';
  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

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
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));
    const assignments = app.get<Model<AssignmentDocument>>(
      getModelToken(Assignment.name),
    );

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (key: string, role: UserRole, extra: Record<string, unknown> = {}) => ({
      name: key,
      email: `${key}@sub-test.com`,
      passwordHash,
      role,
      status: UserStatus.Active,
      ...extra,
    });

    const [admin, teacherA, teacherB, student1, student2] = await users.create([
      mk('admin', UserRole.Admin),
      mk('teacherA', UserRole.Teacher),
      mk('teacherB', UserRole.Teacher),
      mk('student1', UserRole.Student),
      mk('student2', UserRole.Student),
    ]);
    const [parent1, parent2] = await users.create([
      mk('parent1', UserRole.Parent, { childrenIds: [student1._id.toString()] }),
      mk('parent2', UserRole.Parent, { childEmail: 'student2@sub-test.com' }),
    ]);
    for (const u of [admin, teacherA, teacherB, student1, student2, parent1, parent2]) {
      ids[u.name] = u._id.toString();
    }

    const [class1, class2] = await classes.create([
      { name: 'Lớp 1', teacherId: teacherA._id, studentIds: [student1._id] },
      { name: 'Lớp 2', teacherId: teacherB._id, studentIds: [student2._id] },
    ]);
    ids.class1 = class1._id.toString();
    ids.class2 = class2._id.toString();

    const due = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    const [a1, a2] = await assignments.create([
      {
        title: 'Bài lớp 1',
        classId: class1._id,
        type: AssignmentType.Assignment,
        dueDate: due,
        maxScore: 10,
        createdBy: teacherA._id,
      },
      {
        title: 'Bài lớp 2',
        classId: class2._id,
        type: AssignmentType.Assignment,
        dueDate: due,
        maxScore: 10,
        createdBy: teacherB._id,
      },
    ]);
    ids.a1 = a1._id.toString();
    ids.a2 = a2._id.toString();

    for (const key of ['admin', 'teacherA', 'teacherB', 'student1', 'student2', 'parent1', 'parent2']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@sub-test.com`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  const MEMBERS_C1 = ['admin', 'teacherA', 'student1', 'parent1'];
  const OUTSIDERS_C1 = ['teacherB', 'student2', 'parent2'];

  describe('Assignments', () => {
    it.each(MEMBERS_C1)('GET /assignments/class/:classId cho người thuộc lớp (%s)', async (who) => {
      const res = await http().get(`/assignments/class/${ids.class1}`).set(as(who)).expect(200);
      expect(res.body.map((a: { _id: string }) => a._id)).toEqual([ids.a1]);
    });

    it.each(OUTSIDERS_C1)('GET /assignments/class/:classId chặn người ngoài lớp (%s)', async (who) => {
      await http().get(`/assignments/class/${ids.class1}`).set(as(who)).expect(404);
    });

    it.each(MEMBERS_C1)('GET /assignments/:id cho người thuộc lớp (%s)', async (who) => {
      const res = await http().get(`/assignments/${ids.a1}`).set(as(who)).expect(200);
      expect(res.body._id).toBe(ids.a1);
    });

    it.each(OUTSIDERS_C1)('GET /assignments/:id chặn người ngoài lớp (%s)', async (who) => {
      await http().get(`/assignments/${ids.a1}`).set(as(who)).expect(404);
    });

    it('id sai định dạng hoặc không tồn tại => 404', async () => {
      await http().get('/assignments/khong-phai-id').set(as('admin')).expect(404);
      await http().get(`/assignments/${new Types.ObjectId().toString()}`).set(as('admin')).expect(404);
      await http().get(`/assignments/class/${new Types.ObjectId().toString()}`).set(as('admin')).expect(404);
    });

    it('giáo viên không giao bài cho lớp không dạy', async () => {
      await http()
        .post('/assignments')
        .set(as('teacherA'))
        .send({
          title: 'Bài lạc lớp',
          classId: ids.class2,
          type: AssignmentType.Assignment,
          dueDate: new Date(Date.now() + 86_400_000).toISOString(),
          maxScore: 10,
        })
        .expect(404);
    });

    it('giáo viên không sửa/xoá bài của lớp khác', async () => {
      await http().patch(`/assignments/${ids.a1}`).set(as('teacherB')).send({ title: 'x' }).expect(404);
      await http().delete(`/assignments/${ids.a1}`).set(as('teacherB')).expect(404);
    });

    it('giáo viên không chuyển bài sang lớp không dạy', async () => {
      await http()
        .patch(`/assignments/${ids.a1}`)
        .set(as('teacherA'))
        .send({ classId: ids.class2 })
        .expect(404);
    });

    it('giáo viên của lớp sửa được bài', async () => {
      const res = await http()
        .patch(`/assignments/${ids.a1}`)
        .set(as('teacherA'))
        .send({ title: 'Bài lớp 1 (sửa)' })
        .expect(200);
      expect(res.body.title).toBe('Bài lớp 1 (sửa)');
    });
  });

  describe('Submissions', () => {
    const FILE = 'https://example.com/bai-lam.pdf';

    it('học sinh không nộp được bài của lớp mình không học', async () => {
      await http()
        .post('/submissions')
        .set(as('student2'))
        .send({ assignmentId: ids.a1, fileUrl: FILE })
        .expect(404);
    });

    it('vai trò khác học sinh không nộp bài', async () => {
      await http()
        .post('/submissions')
        .set(as('parent1'))
        .send({ assignmentId: ids.a1, fileUrl: FILE })
        .expect(403);
    });

    it('học sinh nộp bài của lớp mình', async () => {
      const r1 = await http()
        .post('/submissions')
        .set(as('student1'))
        .send({ assignmentId: ids.a1, fileUrl: FILE })
        .expect(201);
      ids.sub1 = r1.body._id;
      const r2 = await http()
        .post('/submissions')
        .set(as('student2'))
        .send({ assignmentId: ids.a2, fileUrl: FILE })
        .expect(201);
      ids.sub2 = r2.body._id;
      expect(ids.sub1).toBeTruthy();
      expect(ids.sub2).toBeTruthy();
    });

    it.each(MEMBERS_C1)('GET /submissions/:id cho người liên quan (%s)', async (who) => {
      const res = await http().get(`/submissions/${ids.sub1}`).set(as(who)).expect(200);
      expect(res.body._id).toBe(ids.sub1);
    });

    it.each(OUTSIDERS_C1)('GET /submissions/:id chặn người không liên quan (%s)', async (who) => {
      await http().get(`/submissions/${ids.sub1}`).set(as(who)).expect(404);
    });

    it('GET /submissions/:id với id sai định dạng => 404', async () => {
      await http().get('/submissions/abc').set(as('admin')).expect(404);
    });

    it.each(['admin', 'teacherA', 'student1', 'parent1'])(
      'GET /submissions/student/:studentId trả bài của HS 1 (%s)',
      async (who) => {
        const res = await http()
          .get(`/submissions/student/${ids.student1}`)
          .set(as(who))
          .expect(200);
        expect(res.body.map((s: { _id: string }) => s._id)).toEqual([ids.sub1]);
      },
    );

    it.each(['student2', 'parent2'])(
      'GET /submissions/student/:studentId chặn HS/PH khác (%s)',
      async (who) => {
        await http().get(`/submissions/student/${ids.student1}`).set(as(who)).expect(404);
        await http().get(`/submissions/student/${ids.student1}/stats`).set(as(who)).expect(404);
      },
    );

    it('giáo viên lớp khác không thấy bài nào của HS 1', async () => {
      const list = await http()
        .get(`/submissions/student/${ids.student1}`)
        .set(as('teacherB'))
        .expect(200);
      expect(list.body).toEqual([]);
      const stats = await http()
        .get(`/submissions/student/${ids.student1}/stats`)
        .set(as('teacherB'))
        .expect(200);
      expect(stats.body.total).toBe(0);
    });

    it.each(['admin', 'teacherA', 'student1', 'parent1'])(
      'GET /submissions/student/:studentId/stats (%s)',
      async (who) => {
        const res = await http()
          .get(`/submissions/student/${ids.student1}/stats`)
          .set(as(who))
          .expect(200);
        expect(res.body).toMatchObject({ total: 1, onTime: 1, late: 0, onTimeRate: 100 });
      },
    );

    it('phụ huynh qua childEmail xem được bài của con', async () => {
      const res = await http()
        .get(`/submissions/student/${ids.student2}`)
        .set(as('parent2'))
        .expect(200);
      expect(res.body.map((s: { _id: string }) => s._id)).toEqual([ids.sub2]);
    });

    it('GET /submissions/assignment/:id chỉ admin và giáo viên của lớp', async () => {
      const own = await http().get(`/submissions/assignment/${ids.a1}`).set(as('teacherA')).expect(200);
      expect(own.body).toHaveLength(1);
      await http().get(`/submissions/assignment/${ids.a1}`).set(as('admin')).expect(200);
      await http().get(`/submissions/assignment/${ids.a1}`).set(as('teacherB')).expect(404);
      await http().get(`/submissions/assignment/${ids.a1}`).set(as('student1')).expect(403);
      await http().get('/submissions/assignment/abc').set(as('teacherA')).expect(404);
    });
  });
});
