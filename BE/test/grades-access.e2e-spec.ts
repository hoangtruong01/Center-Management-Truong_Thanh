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
import { Grade, GradeDocument } from '../src/grades/schemas/grade.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * BE-02 module grades (G1-1, G1-6, G1-9, G1-12, G1-13, G1-15, G1-16, G1-17).
 * Chi nhánh B1: GV A, GV B, HS 1, HS 2, PH 1 (con HS 1), thêm 22 HS phụ (kiểm trần 20 dòng).
 * Chi nhánh B2: HS 3.
 * Lớp 1: GV A; HS 1, HS 2. Lớp 2: GV B; HS 2. Lớp 3 (B2): không GV; HS 3.
 * Điểm có sẵn: HS1@L1 8/10, HS2@L1 6/10, HS2@L2 10/10, HS3@L3 9/10.
 */
describe('Grades access (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let grades: Model<GradeDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const B1 = new Types.ObjectId();
  const B2 = new Types.ObjectId();

  const PASSWORD = 'Test123!';
  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const oid = (k: string) => new Types.ObjectId(ids[k]);
  type Row = Record<string, unknown>;
  const sidOf = (g: { studentId: string | { _id: string } }) =>
    typeof g.studentId === 'string' ? g.studentId : g.studentId._id;
  const classOf = (g: { classId: string | { _id: string } }) =>
    typeof g.classId === 'string' ? g.classId : g.classId._id;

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
    grades = app.get<Model<GradeDocument>>(getModelToken(Grade.name));

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (key: string, role: UserRole, extra: Record<string, unknown> = {}) => ({
      name: key,
      email: `${key}@grd-test.com`,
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
      mk('student3', UserRole.Student, { branchId: B2 }),
    ]);
    for (const u of created) ids[u.name] = u._id.toString();
    const [p1] = await users.create([mk('parent1', UserRole.Parent, { childrenIds: [ids.student1] })]);
    ids.parent1 = p1._id.toString();
    const fillers = await users.create(
      Array.from({ length: 22 }, (_, i) => mk(`filler${i}`, UserRole.Student)),
    );

    const [c1, c2, c3] = await classes.create([
      { name: 'Lớp 1', teacherId: oid('teacherA'), studentIds: [oid('student1'), oid('student2')] },
      { name: 'Lớp 2', teacherId: oid('teacherB'), studentIds: [oid('student2')] },
      { name: 'Lớp 3', studentIds: [oid('student3')] },
    ]);
    ids.class1 = c1._id.toString();
    ids.class2 = c2._id.toString();
    ids.class3 = c3._id.toString();

    const g = (student: string, cls: string, score: number) => ({
      studentId: oid(student),
      classId: oid(cls),
      score,
      maxScore: 10,
      type: 'manual',
      gradedBy: oid('admin'),
      gradedAt: new Date(),
    });
    await grades.create([
      g('student1', 'class1', 8),
      g('student2', 'class1', 6),
      g('student2', 'class2', 10),
      g('student3', 'class3', 9),
    ]);

    await grades.create(
      fillers.map((f) => ({ ...g('student1', 'class1', 1), studentId: f._id })),
    );
    await grades.db.collection('attendances').insertMany(
      [oid('student1'), ...fillers.map((f) => f._id)].map((studentId) => ({
        sessionId: new Types.ObjectId(),
        studentId,
        status: 'present',
      })),
    );

    // Bài tập lớp 1 (ghi thẳng vào collection, chỉ cần classId cho kiểm quyền).
    ids.assignment1 = new Types.ObjectId().toString();
    await grades.db
      .collection('assignments')
      .insertOne({ _id: oid('assignment1'), classId: oid('class1'), title: 'BT 1', maxScore: 10 });

    for (const key of ['admin', 'teacherA', 'teacherB', 'student1', 'student2', 'parent1']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@grd-test.com`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('POST /grades/manual (G1-6)', () => {
    const body = (extra: Record<string, unknown> = {}) => ({
      studentId: ids.student1,
      classId: ids.class1,
      score: 7,
      maxScore: 10,
      category: 'khac',
      ...extra,
    });

    it('GV lớp nhập điểm HS trong lớp: 201', async () => {
      const res = await http().post('/grades/manual').set(as('teacherA')).send(body()).expect(201);
      expect(res.body.gradedBy._id).toBe(ids.teacherA);
      expect(res.body.gradedBy.email).toBeUndefined();
      await grades.deleteOne({ _id: res.body._id });
    });

    it('GV không dạy lớp => 404; HS ngoài lớp => 404', async () => {
      await http().post('/grades/manual').set(as('teacherA')).send(body({ classId: ids.class2, studentId: ids.student2 })).expect(404);
      await http().post('/grades/manual').set(as('teacherA')).send(body({ studentId: ids.student3 })).expect(404);
    });

    it('maxScore vượt trần 100 => 400; điểm lớn hơn maxScore => 400 SCORE_EXCEEDS_MAX', async () => {
      await http().post('/grades/manual').set(as('admin')).send(body({ maxScore: 1e9 })).expect(400);
      const res = await http().post('/grades/manual').set(as('admin')).send(body({ score: 11 })).expect(400);
      expect(res.body.code).toBe('SCORE_EXCEEDS_MAX');
    });
  });

  describe('Bảng điểm (G1-9, G1-12)', () => {
    it('tạo: GV lớp và admin được; GV khác => 404', async () => {
      const res = await http()
        .post('/grades/sheets')
        .set(as('teacherA'))
        .send({ title: 'KT 15p', classId: ids.class1, category: 'test_15p', maxScore: 10 })
        .expect(201);
      ids.sheet1 = res.body._id;
      await http()
        .post('/grades/sheets')
        .set(as('teacherB'))
        .send({ title: 'x', classId: ids.class1, category: 'test_15p', maxScore: 10 })
        .expect(404);
      await http()
        .post('/grades/sheets')
        .set(as('admin'))
        .send({ title: 'KT admin', classId: ids.class1, category: 'test_15p', maxScore: 10 })
        .expect(201);
    });

    it('xem: GV lớp được, GV khác => 404, id sai => 404', async () => {
      const res = await http().get(`/grades/sheets/${ids.sheet1}`).set(as('teacherA')).expect(200);
      expect(res.body.students).toHaveLength(2);
      expect(res.body.gradingSheet.createdBy.email).toBeUndefined();
      await http().get(`/grades/sheets/${ids.sheet1}`).set(as('teacherB')).expect(404);
      await http().get('/grades/sheets/abc').set(as('admin')).expect(404);
    });

    it('chấm: HS ngoài lớp hoặc điểm vượt => không ghi gì', async () => {
      await http()
        .post(`/grades/sheets/${ids.sheet1}/grade`)
        .set(as('teacherA'))
        .send({ grades: [{ studentId: ids.student1, score: 9 }, { studentId: ids.student3, score: 9 }] })
        .expect(404);
      const over = await http()
        .post(`/grades/sheets/${ids.sheet1}/grade`)
        .set(as('teacherA'))
        .send({ grades: [{ studentId: ids.student1, score: 9 }, { studentId: ids.student2, score: 11 }] })
        .expect(400);
      expect(over.body.code).toBe('SCORE_EXCEEDS_MAX');
      expect(await grades.countDocuments({ gradingSheetId: oid('sheet1') })).toBe(0);
    });

    it('chấm: GV khác => 404; GV lớp => 201', async () => {
      await http()
        .post(`/grades/sheets/${ids.sheet1}/grade`)
        .set(as('teacherB'))
        .send({ grades: [{ studentId: ids.student2, score: 5 }] })
        .expect(404);
      const res = await http()
        .post(`/grades/sheets/${ids.sheet1}/grade`)
        .set(as('teacherA'))
        .send({ grades: [{ studentId: ids.student1, score: 9 }] })
        .expect(201);
      expect(res.body.count).toBe(1);
      await grades.deleteMany({ gradingSheetId: oid('sheet1') });
    });
  });

  describe('GET /grades/assignment/:id (G1-13)', () => {
    it('GV lớp được; GV khác => 404; id sai => 404', async () => {
      await http().get(`/grades/assignment/${ids.assignment1}`).set(as('teacherA')).expect(200);
      await http().get(`/grades/assignment/${ids.assignment1}`).set(as('teacherB')).expect(404);
      await http().get('/grades/assignment/abc').set(as('admin')).expect(404);
    });
  });

  describe('Điểm của học sinh (G1-1)', () => {
    it('HS xem của mình được, của HS khác => 404', async () => {
      await http().get(`/grades/student/${ids.student1}`).set(as('student1')).expect(200);
      await http().get(`/grades/student/${ids.student2}`).set(as('student1')).expect(404);
    });

    it('PH xem con được, HS khác => 404', async () => {
      await http().get(`/grades/student/${ids.student1}/stats`).set(as('parent1')).expect(200);
      await http().get(`/grades/student/${ids.student2}/stats`).set(as('parent1')).expect(404);
    });

    it('GV chỉ thấy điểm ở lớp mình dạy; không dạy HS => 404', async () => {
      const admin = await http().get(`/grades/student/${ids.student2}`).set(as('admin')).expect(200);
      expect(admin.body).toHaveLength(2);
      const a = await http().get(`/grades/student/${ids.student2}`).set(as('teacherA')).expect(200);
      expect(a.body.map(classOf)).toEqual([ids.class1]);
      const b = await http().get(`/grades/student/${ids.student2}/stats`).set(as('teacherB')).expect(200);
      expect(b.body.totalGrades).toBe(1);
      expect(b.body.averageScore).toBe(100);
      await http().get(`/grades/student/${ids.student1}`).set(as('teacherB')).expect(404);
    });

    it('/class/:classId: GV không dạy lớp đó => 404; HS xem lớp mình được', async () => {
      await http().get(`/grades/student/${ids.student2}/class/${ids.class2}`).set(as('teacherA')).expect(404);
      const res = await http()
        .get(`/grades/student/${ids.student2}/class/${ids.class2}`)
        .set(as('student2'))
        .expect(200);
      expect(res.body).toHaveLength(1);
    });

    it('id sai định dạng => 404', async () => {
      await http().get('/grades/student/abc').set(as('admin')).expect(404);
      await http().get(`/grades/student/${ids.student1}/class/abc`).set(as('admin')).expect(404);
    });
  });

  describe('Xếp hạng trong lớp (G1-17)', () => {
    it('HS trong lớp: chỉ hạng, tên, điểm TB, isMe', async () => {
      const res = await http().get(`/grades/class/${ids.class1}/ranking`).set(as('student1')).expect(200);
      expect(res.body).toHaveLength(2);
      for (const row of res.body as Row[]) {
        expect(Object.keys(row).sort()).toEqual(['averageScore', 'isMe', 'rank', 'studentName']);
      }
      const me = (res.body as Row[]).find((r) => r.isMe);
      expect(me).toMatchObject({ studentName: 'student1', averageScore: 8, rank: 1 });
    });

    it('GV lớp: đủ trường; GV khác, PH không có con trong lớp => 404', async () => {
      const res = await http().get(`/grades/class/${ids.class1}/ranking`).set(as('teacherA')).expect(200);
      expect(res.body[0].studentId).toBeDefined();
      await http().get(`/grades/class/${ids.class1}/ranking`).set(as('teacherB')).expect(404);
      await http().get(`/grades/class/${ids.class2}/ranking`).set(as('parent1')).expect(404);
    });

    it('/rank: HS xem hạng của mình được, của bạn => 404', async () => {
      const res = await http()
        .get(`/grades/student/${ids.student1}/class/${ids.class1}/rank`)
        .set(as('student1'))
        .expect(200);
      expect(res.body.rank).toBe(1);
      await http()
        .get(`/grades/student/${ids.student2}/class/${ids.class1}/rank`)
        .set(as('student1'))
        .expect(404);
    });
  });

  describe('Leaderboard (G1-15, G1-16)', () => {
    it('HS: tối đa 20 dòng, chỉ trường công khai, chỉ chi nhánh mình', async () => {
      const res = await http().get('/grades/leaderboard?limit=100').set(as('student1')).expect(200);
      expect(res.body.score).toHaveLength(20);
      expect(res.body.attendance).toHaveLength(20);
      for (const row of res.body.score as Row[]) {
        expect(Object.keys(row).sort()).toEqual(['averageScore', 'isMe', 'rank', 'studentName']);
      }
      for (const row of res.body.attendance as Row[]) {
        expect(Object.keys(row).sort()).toEqual(['attendanceRate', 'isMe', 'rank', 'studentName']);
      }
      // 24 HS chi nhánh B1, không tính HS 3 ở B2.
      expect(res.body.summary.totalStudents).toBe(24);
      expect((res.body.score as Row[]).find((r) => r.isMe)?.studentName).toBe('student1');
    });

    it('HS gửi chi nhánh khác => 403; lớp không thuộc => 404', async () => {
      await http().get(`/grades/leaderboard?branchId=${B2.toString()}`).set(as('student1')).expect(403);
      await http().get(`/grades/leaderboard?classId=${ids.class3}`).set(as('student1')).expect(404);
    });

    it('admin chọn chi nhánh: đủ trường', async () => {
      const res = await http()
        .get(`/grades/leaderboard?branchId=${B2.toString()}`)
        .set(as('admin'))
        .expect(200);
      expect(res.body.score).toHaveLength(1);
      expect(res.body.score[0]).toMatchObject({ studentId: ids.student3, averageScore: 9 });
    });

    it('/teacher: chỉ HS lớp mình dạy, điểm chỉ tính ở lớp đó', async () => {
      const res = await http().get('/grades/leaderboard/teacher').set(as('teacherB')).expect(200);
      expect(res.body.score.map((r: Row) => r.studentId)).toEqual([ids.student2]);
      expect(res.body.score[0].averageScore).toBe(10);
      await http().get(`/grades/leaderboard/teacher?classId=${ids.class1}`).set(as('teacherB')).expect(404);
    });

    it('chuyên cần: rate = (có mặt + muộn) / tổng; thứ hạng theo công thức mới', async () => {
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      const [s4] = await users.create([
        {
          name: 'student4',
          email: 'student4@grd-test.com',
          passwordHash: 'x',
          role: UserRole.Student,
          status: UserStatus.Active,
          branchId: B2,
        },
      ]);
      const rec = (studentId: Types.ObjectId, status: string) => ({
        sessionId: new Types.ObjectId(),
        studentId,
        status,
        source: 'manual',
      });
      // HS 3: có mặt, muộn, muộn, vắng => mới 75% (cũ chỉ tính có mặt: 25%).
      // HS 4: có mặt, có mặt, vắng, có phép => 50% (cũ cũng 50%).
      // Cách cũ HS 4 đứng trên; cách mới HS 3 đứng trên.
      await grades.db.collection('attendances').insertMany([
        rec(oid('student3'), 'present'),
        rec(oid('student3'), 'late'),
        rec(oid('student3'), 'late'),
        rec(oid('student3'), 'absent'),
        rec(s4._id, 'present'),
        rec(s4._id, 'present'),
        rec(s4._id, 'absent'),
        rec(s4._id, 'excused'),
      ]);

      const res = await http()
        .get(`/grades/leaderboard?branchId=${B2.toString()}`)
        .set(as('admin'))
        .expect(200);
      expect(res.body.attendance[0]).toMatchObject({
        rank: 1,
        studentId: ids.student3,
        attendanceRate: 75,
        presentCount: 3,
        totalSessions: 4,
      });
      expect(res.body.attendance[1]).toMatchObject({
        rank: 2,
        studentId: s4._id.toString(),
        attendanceRate: 50,
        presentCount: 2,
        totalSessions: 4,
      });
      expect(res.body.summary.averageAttendanceRate).toBe(63);
    });

    it('/my-rank: tính trên toàn chi nhánh', async () => {
      const res = await http().get('/grades/leaderboard/my-rank').set(as('student1')).expect(200);
      expect(res.body.totalStudents).toBe(24);
      expect(typeof res.body.scoreRank).toBe('number');
    });

    describe('chỉ xếp hạng HS đã có dữ liệu (LRN-10)', () => {
      const B3 = new Types.ObjectId();
      const people: Record<string, string> = {};
      const board = async (who = 'admin') =>
        (await http().get(`/grades/leaderboard?branchId=${B3.toString()}`).set(as(who)).expect(200)).body;

      beforeAll(async () => {
        const users = app.get<Model<UserDocument>>(getModelToken(User.name));
        const classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));
        const [owner] = await users.find({ email: 'student1@grd-test.com' });
        for (const key of ['moi', 'diem0', 'vang', 'huy']) {
          const [u] = await users.create([
            {
              name: key,
              email: `${key}@grd-test.com`,
              passwordHash: owner.passwordHash,
              role: UserRole.Student,
              status: UserStatus.Active,
              branchId: B3,
            },
          ]);
          people[key] = u._id.toString();
          const res = await http().post('/auth/login').send({ email: u.email, password: PASSWORD }).expect(201);
          tokens[key] = res.body.accessToken;
        }
        const [cls] = await classes.create([
          {
            name: 'Lớp 0',
            teacherId: oid('teacherB'),
            studentIds: Object.values(people).map((id) => new Types.ObjectId(id)),
          },
        ]);
        ids.class0 = cls._id.toString();
      });

      it('chưa ai có dữ liệu: danh sách rỗng, my-rank null', async () => {
        const res = await board();
        expect(res).toEqual({
          score: [],
          attendance: [],
          summary: {
            totalStudents: 0,
            scoreStudents: 0,
            attendanceStudents: 0,
            averageScore: 0,
            averageAttendanceRate: 0,
          },
        });
        const mine = await http().get('/grades/leaderboard/my-rank').set(as('moi')).expect(200);
        expect(mine.body).toEqual({
          scoreRank: null,
          attendanceRank: null,
          totalStudents: 0,
          scoreStudents: 0,
          attendanceStudents: 0,
        });
      });

      it('HS điểm 0, chuyên cần 0% có hạng; HS chưa có bài hoặc chỉ có buổi đã huỷ thì không', async () => {
        const id = (k: string) => new Types.ObjectId(people[k]);
        await grades.create([
          { studentId: id('diem0'), classId: oid('class0'), score: 0, maxScore: 10, type: 'manual', gradedBy: oid('admin'), gradedAt: new Date() },
        ] as never);
        const cancelled = new Types.ObjectId();
        await grades.db.collection('sessions').insertOne({ _id: cancelled, status: 'cancelled', classId: oid('class0') });
        await grades.db.collection('attendances').insertMany([
          { sessionId: new Types.ObjectId(), studentId: id('vang'), status: 'absent' },
          { sessionId: cancelled, studentId: id('huy'), status: 'present' },
        ]);

        const res = await board();
        expect(res.score.map((r: Row) => [r.studentName, r.rank, r.averageScore])).toEqual([['diem0', 1, 0]]);
        expect(res.attendance.map((r: Row) => [r.studentName, r.rank, r.attendanceRate])).toEqual([['vang', 1, 0]]);
        expect(res.summary).toMatchObject({ totalStudents: 2, scoreStudents: 1, attendanceStudents: 1 });

        const teacher = await http()
          .get(`/grades/leaderboard/teacher?classId=${ids.class0}`)
          .set(as('teacherB'))
          .expect(200);
        expect(teacher.body.score.map((r: Row) => r.studentName)).toEqual(['diem0']);
        expect(teacher.body.attendance.map((r: Row) => r.studentName)).toEqual(['vang']);

        // HS thấy bảng nhưng không thấy số bài của bạn.
        const pub = await board('moi');
        expect(Object.keys(pub.score[0]).sort()).toEqual(['averageScore', 'isMe', 'rank', 'studentName']);
        const ranks = async (k: string) => {
          const { body } = await http().get('/grades/leaderboard/my-rank').set(as(k)).expect(200);
          return [body.scoreRank, body.attendanceRank];
        };
        expect(await ranks('diem0')).toEqual([1, null]);
        expect(await ranks('vang')).toEqual([null, 1]);
        expect(await ranks('moi')).toEqual([null, null]);
        expect(await ranks('huy')).toEqual([null, null]);
      });
    });

    describe('bằng nhau thì cùng hạng, người sau nhảy hạng', () => {
      const B4 = new Types.ObjectId();
      // Điểm: b và c bằng nhau dù khác thang điểm. Chuyên cần: a và d cùng 100%, b và c cùng 50%.
      const people = [
        { name: 'a', score: 9, maxScore: 10, present: 1, absent: 0 },
        { name: 'b', score: 8, maxScore: 10, present: 1, absent: 1 },
        { name: 'c', score: 40, maxScore: 50, present: 2, absent: 2 },
        { name: 'd', score: 7, maxScore: 10, present: 3, absent: 0 },
        { name: 'e', score: 2, maxScore: 10, present: 0, absent: 1 },
      ];
      const SCORE_RANKS = { a: 1, b: 2, c: 2, d: 4, e: 5 };
      const ATTENDANCE_RANKS = { d: 1, a: 1, c: 3, b: 3, e: 5 };
      const ranksOf = (rows: Row[]) =>
        Object.fromEntries(rows.map((r) => [r.studentName, r.rank]));

      beforeAll(async () => {
        const users = app.get<Model<UserDocument>>(getModelToken(User.name));
        const classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));
        const [owner] = await users.find({ email: 'student1@grd-test.com' });
        const day = 24 * 60 * 60 * 1000;
        const created = await users.create(
          people.map(({ name }, i) => ({
            name,
            email: `hang-${name}@grd-test.com`,
            passwordHash: owner.passwordHash,
            role: UserRole.Student,
            status: UserStatus.Active,
            branchId: B4,
            // Người tạo sau có tài khoản lâu hơn, nên đứng dòng trên khi cùng chuyên cần.
            createdAt: new Date(Date.now() - (i + 1) * 10 * day),
          })),
        );
        const [cls] = await classes.create([
          { name: 'Lớp hạng', teacherId: oid('teacherB'), studentIds: created.map((u) => u._id) },
        ]);
        ids.classRank = cls._id.toString();
        await grades.create(
          people.map(({ score, maxScore }, i) => ({
            studentId: created[i]._id,
            classId: cls._id,
            score,
            maxScore,
            type: 'manual',
            gradedBy: oid('admin'),
            gradedAt: new Date(),
          })) as never,
        );
        await grades.db.collection('attendances').insertMany(
          people.flatMap(({ present, absent }, i) =>
            [
              ...Array<string>(present).fill('present'),
              ...Array<string>(absent).fill('absent'),
            ].map((status) => ({
              sessionId: new Types.ObjectId(),
              studentId: created[i]._id,
              status,
            })),
          ),
        );
        for (const { name } of people) {
          const res = await http()
            .post('/auth/login')
            .send({ email: `hang-${name}@grd-test.com`, password: PASSWORD })
            .expect(201);
          tokens[`hang-${name}`] = res.body.accessToken;
        }
      });

      it.each([
        ['admin', () => `/grades/leaderboard?branchId=${B4.toString()}`],
        ['hang-a', () => '/grades/leaderboard'],
        ['hang-a', () => `/grades/leaderboard?classId=${ids.classRank}`],
        ['teacherB', () => `/grades/leaderboard/teacher?classId=${ids.classRank}`],
      ])('%s xem bảng %#', async (who, url) => {
        const { body } = await http().get(url()).set(as(who)).expect(200);
        expect(ranksOf(body.score)).toEqual(SCORE_RANKS);
        expect(ranksOf(body.attendance)).toEqual(ATTENDANCE_RANKS);
        expect(body.score.map((r: Row) => r.rank)).toEqual([1, 2, 2, 4, 5]);
        // Cùng tỉ lệ: tài khoản lâu hơn vẫn đứng dòng trên.
        expect(body.attendance.map((r: Row) => r.studentName)).toEqual(['d', 'a', 'c', 'b', 'e']);
      });

      it('/my-rank khớp với bảng', async () => {
        for (const { name } of people) {
          const { body } = await http()
            .get('/grades/leaderboard/my-rank')
            .set(as(`hang-${name}`))
            .expect(200);
          expect([name, body.scoreRank, body.attendanceRank]).toEqual([
            name,
            SCORE_RANKS[name as 'a'],
            ATTENDANCE_RANKS[name as 'a'],
          ]);
        }
      });

      it('cắt bớt dòng vẫn giữ đúng hạng', async () => {
        const { body } = await http()
          .get(`/grades/leaderboard?branchId=${B4.toString()}&limit=3`)
          .set(as('admin'))
          .expect(200);
        expect(body.score.map((r: Row) => r.rank)).toEqual([1, 2, 2]);
        expect(body.attendance.map((r: Row) => r.rank)).toEqual([1, 1, 3]);
      });
    });
  });
});
