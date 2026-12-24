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
  Assessment,
  AssessmentDocument,
} from '../src/assessments/schemas/assessment.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * BE-02 module assessments (G1-2 GET, G1-5 PATCH, G1-8 POST).
 * Lớp 1: GV A; HS 1, HS 2. Lớp 2: GV B; HS 2. HS 3 không ở lớp nào.
 * PH 1: con HS 1 (childrenIds). PH 2: con HS 2 (childEmail).
 * Đánh giá có sẵn: a1 HS1@L1 (GV A) 8/10, a2 HS2@L1 (GV A) 6/10, a3 HS2@L2 (GV B) 9/10,
 * a4 HS2@L2 do GV A tạo (GV A không dạy lớp 2 nhưng là người tạo).
 */
describe('Assessments access (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let assessments: Model<AssessmentDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const B1 = new Types.ObjectId();

  const PASSWORD = 'Test123!';
  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const oid = (k: string) => new Types.ObjectId(ids[k]);
  type Row = { _id: string; studentId: string; classId: string; teacherId?: string };
  const idsOf = (rows: Row[]) => rows.map((r) => r._id).sort();
  const expectIds = (rows: Row[], keys: string[]) =>
    expect(idsOf(rows)).toEqual(keys.map((k) => ids[k]).sort());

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
    assessments = app.get<Model<AssessmentDocument>>(getModelToken(Assessment.name));

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (key: string, role: UserRole, extra: Record<string, unknown> = {}) => ({
      name: key,
      email: `${key}@asm-test.com`,
      passwordHash,
      role,
      status: UserStatus.Active,
      branchId: B1,
      ...extra,
    });
    const created = await users.create([
      mk('admin', UserRole.Admin, { branchId: undefined }),
      mk('teacherA', UserRole.Teacher),
      mk('teacherB', UserRole.Teacher),
      mk('student1', UserRole.Student),
      mk('student2', UserRole.Student),
      mk('student3', UserRole.Student),
    ]);
    for (const u of created) ids[u.name] = u._id.toString();
    const parents = await users.create([
      mk('parent1', UserRole.Parent, { childrenIds: [ids.student1] }),
      mk('parent2', UserRole.Parent, { childEmail: 'student2@asm-test.com' }),
    ]);
    for (const u of parents) ids[u.name] = u._id.toString();

    const [c1, c2] = await classes.create([
      { name: 'Lớp 1', teacherId: oid('teacherA'), studentIds: [oid('student1'), oid('student2')] },
      { name: 'Lớp 2', teacherId: oid('teacherB'), studentIds: [oid('student2')] },
    ]);
    ids.class1 = c1._id.toString();
    ids.class2 = c2._id.toString();

    const a = (student: string, cls: string, teacher: string, score: number) => ({
      studentId: oid(student),
      classId: oid(cls),
      teacherId: oid(teacher),
      title: `${student}@${cls}`,
      type: 'test',
      score,
      maxScore: 10,
    });
    const seeded = await assessments.create([
      a('student1', 'class1', 'teacherA', 8),
      a('student2', 'class1', 'teacherA', 6),
      a('student2', 'class2', 'teacherB', 9),
      a('student2', 'class2', 'teacherA', 7),
    ]);
    seeded.forEach((d, i) => (ids[`a${i + 1}`] = d._id.toString()));

    for (const key of ['admin', 'teacherA', 'teacherB', 'student1', 'student2', 'parent1', 'parent2']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@asm-test.com`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('POST /assessments (G1-8)', () => {
    const body = (extra: Record<string, unknown> = {}) => ({
      classId: ids.class1,
      studentId: ids.student1,
      title: 'Kiểm tra 15 phút',
      type: 'test',
      score: 7,
      maxScore: 10,
      ...extra,
    });

    it('GV lớp tạo cho HS trong lớp: 201, teacherId là người tạo', async () => {
      const res = await http().post('/assessments').set(as('teacherA')).send(body()).expect(201);
      expect(res.body.teacherId).toBe(ids.teacherA);
      await assessments.deleteOne({ _id: res.body._id });
    });

    it('Admin tạo: 201', async () => {
      const res = await http().post('/assessments').set(as('admin')).send(body()).expect(201);
      expect(res.body.teacherId).toBe(ids.admin);
      await assessments.deleteOne({ _id: res.body._id });
    });

    it('GV không dạy lớp => 404; HS ngoài lớp => 404', async () => {
      await http()
        .post('/assessments')
        .set(as('teacherA'))
        .send(body({ classId: ids.class2, studentId: ids.student2 }))
        .expect(404);
      await http()
        .post('/assessments')
        .set(as('teacherA'))
        .send(body({ studentId: ids.student3 }))
        .expect(404);
      await http()
        .post('/assessments')
        .set(as('admin'))
        .send(body({ studentId: ids.student3 }))
        .expect(404);
    });

    it('Lớp không tồn tại => 404', async () => {
      await http()
        .post('/assessments')
        .set(as('admin'))
        .send(body({ classId: new Types.ObjectId().toString() }))
        .expect(404);
    });

    it('HS, PH => 403', async () => {
      await http().post('/assessments').set(as('student1')).send(body()).expect(403);
      await http().post('/assessments').set(as('parent1')).send(body()).expect(403);
    });

    it('Dữ liệu sai => 400', async () => {
      const bad: Record<string, unknown>[] = [
        { classId: 'abc' },
        { studentId: 'abc' },
        { title: 'x'.repeat(201) },
        { feedback: 'x'.repeat(2001) },
        { score: -1 },
        { score: 101, maxScore: 100 },
        { maxScore: 0 },
        { maxScore: 1000 },
        { teacherId: ids.teacherB },
      ];
      for (const extra of bad) {
        await http().post('/assessments').set(as('teacherA')).send(body(extra)).expect(400);
      }
    });

    it('Điểm lớn hơn điểm tối đa => 400 SCORE_EXCEEDS_MAX', async () => {
      const res = await http()
        .post('/assessments')
        .set(as('teacherA'))
        .send(body({ score: 11, maxScore: 10 }))
        .expect(400);
      expect(res.body.code).toBe('SCORE_EXCEEDS_MAX');
    });
  });

  describe('GET /assessments (G1-2)', () => {
    const get = (who: string, query: Record<string, string> = {}) =>
      http().get('/assessments').query(query).set(as(who));

    it('Không tham số: HS thấy của mình, PH thấy của con, admin/GV nhận []', async () => {
      expectIds((await get('student1').expect(200)).body, ['a1']);
      expectIds((await get('student2').expect(200)).body, ['a2', 'a3', 'a4']);
      expectIds((await get('parent1').expect(200)).body, ['a1']);
      expectIds((await get('parent2').expect(200)).body, ['a2', 'a3', 'a4']);
      expect((await get('admin').expect(200)).body).toEqual([]);
      expect((await get('teacherA').expect(200)).body).toEqual([]);
    });

    it('studentId: HS/PH chỉ xem mình/con, người khác => 404', async () => {
      expectIds((await get('student1', { studentId: ids.student1 }).expect(200)).body, ['a1']);
      await get('student1', { studentId: ids.student2 }).expect(404);
      await get('parent1', { studentId: ids.student2 }).expect(404);
      expectIds((await get('parent2', { studentId: ids.student2 }).expect(200)).body, [
        'a2',
        'a3',
        'a4',
      ]);
    });

    it('studentId: GV chỉ thấy đánh giá ở lớp mình dạy; HS không học GV => 404', async () => {
      expectIds((await get('teacherB', { studentId: ids.student2 }).expect(200)).body, [
        'a3',
        'a4',
      ]);
      expectIds((await get('teacherA', { studentId: ids.student2 }).expect(200)).body, ['a2']);
      await get('teacherB', { studentId: ids.student1 }).expect(404);
      expectIds((await get('admin', { studentId: ids.student2 }).expect(200)).body, [
        'a2',
        'a3',
        'a4',
      ]);
    });

    it('classId: GV lớp/admin thấy cả lớp; HS/PH chỉ của mình/con; không thuộc lớp => 404', async () => {
      expectIds((await get('teacherA', { classId: ids.class1 }).expect(200)).body, ['a1', 'a2']);
      expectIds((await get('admin', { classId: ids.class1 }).expect(200)).body, ['a1', 'a2']);
      expectIds((await get('student1', { classId: ids.class1 }).expect(200)).body, ['a1']);
      expectIds((await get('parent2', { classId: ids.class1 }).expect(200)).body, ['a2']);
      await get('teacherA', { classId: ids.class2 }).expect(404);
      await get('student1', { classId: ids.class2 }).expect(404);
      await get('parent1', { classId: ids.class2 }).expect(404);
    });

    it('classId + studentId: GV lớp lọc theo HS', async () => {
      expectIds(
        (await get('teacherB', { classId: ids.class2, studentId: ids.student2 }).expect(200)).body,
        ['a3', 'a4'],
      );
    });

    it('Id sai định dạng hoặc không tồn tại => 404', async () => {
      await get('admin', { classId: 'abc' }).expect(404);
      await get('admin', { studentId: 'abc' }).expect(404);
      await get('admin', { classId: new Types.ObjectId().toString() }).expect(404);
    });

    it('limit: giới hạn số dòng, mới nhất trước', async () => {
      const res = await get('student2', { limit: '1' }).expect(200);
      expect(idsOf(res.body)).toEqual([ids.a4]);
      const all = await get('student2', { limit: 'abc' }).expect(200);
      expect(all.body).toHaveLength(3);
    });
  });

  describe('PATCH /assessments/:id (G1-5)', () => {
    const patch = (who: string, key: string, body: Record<string, unknown>) =>
      http().patch(`/assessments/${ids[key] ?? key}`).set(as(who)).send(body);

    it('GV lớp sửa điểm/nhận xét: 200', async () => {
      const res = await patch('teacherA', 'a1', { score: 9, feedback: 'Tốt' }).expect(200);
      expect(res.body.score).toBe(9);
      expect(res.body.feedback).toBe('Tốt');
    });

    it('Người tạo vẫn sửa được dù không dạy lớp; admin sửa được', async () => {
      await patch('teacherA', 'a4', { score: 8 }).expect(200);
      await patch('admin', 'a3', { feedback: 'Admin' }).expect(200);
    });

    it('GV khác lớp, không phải người tạo => 404', async () => {
      await patch('teacherB', 'a1', { score: 1 }).expect(404);
      const doc = await assessments.findById(ids.a1).lean();
      expect(doc?.score).toBe(9);
    });

    it('HS, PH => 403', async () => {
      await patch('student1', 'a1', { score: 10 }).expect(403);
      await patch('parent1', 'a1', { score: 10 }).expect(403);
    });

    it('Id sai hoặc không tồn tại => 404', async () => {
      await patch('admin', 'abc', { score: 5 }).expect(404);
      await patch('admin', new Types.ObjectId().toString(), { score: 5 }).expect(404);
    });

    it('Không đổi được HS/lớp/người tạo => 400', async () => {
      await patch('teacherA', 'a1', { studentId: ids.student2 }).expect(400);
      await patch('teacherA', 'a1', { classId: ids.class2 }).expect(400);
      await patch('teacherA', 'a1', { teacherId: ids.teacherB }).expect(400);
    });

    it('Điểm vượt điểm tối đa (tính cả giá trị đang lưu) => 400 SCORE_EXCEEDS_MAX', async () => {
      const r1 = await patch('teacherA', 'a1', { score: 11 }).expect(400);
      expect(r1.body.code).toBe('SCORE_EXCEEDS_MAX');
      const r2 = await patch('teacherA', 'a1', { maxScore: 5 }).expect(400);
      expect(r2.body.code).toBe('SCORE_EXCEEDS_MAX');
      await patch('teacherA', 'a1', { score: 20, maxScore: 20 }).expect(200);
    });
  });
});
