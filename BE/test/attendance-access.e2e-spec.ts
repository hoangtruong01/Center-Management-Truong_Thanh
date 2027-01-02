import './marking-always-open';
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
import { Session, SessionDocument } from '../src/sessions/schemas/session.schema';
import {
  Attendance,
  AttendanceDocument,
} from '../src/attendance/schemas/attendance.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

const DAY = 24 * 3600 * 1000;
const HOUR = 3600 * 1000;

/** HS vào lớp từ trước mọi buổi trong test (mốc vào lớp chắc chắn). */
const enrolledLongAgo = (studentIds: Types.ObjectId[]) =>
  studentIds.map((studentId) => ({
    studentId,
    enrolledAt: new Date(Date.now() - 365 * DAY),
    enrolledAtSource: 'exact' as const,
  }));
const VN_OFFSET = 7 * HOUR;

/** Ngày theo giờ VN (YYYY-MM-DD) của một thời điểm. */
const vnDate = (d: Date) => new Date(d.getTime() + VN_OFFSET).toISOString().slice(0, 10);

/**
 * BE-02 module attendance.
 * Lớp 1: GV A; HS 1, HS 3, HS 4. Lớp 2: GV B; HS 2, HS 4.
 * PH 1 có con HS 1 (childrenIds). PH 2 có con HS 2 (childEmail).
 * Buổi (đều đã kết thúc):
 *  - s1: lớp 1, đã duyệt.         - sP: lớp 1, chờ duyệt (không tự đánh vắng).
 *  - s2: lớp 2, đã duyệt.         - sSub: lớp 2, đã duyệt, GV A dạy thay.
 */
describe('Attendance access (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const dates: Record<string, string> = {};

  const PASSWORD = 'Test123!';
  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  type Rec = {
    _id: string;
    status: string;
    source?: string;
    sessionId: string | { _id: string };
    studentId: string | { _id: string };
  };
  const sid = (r: Rec) => (typeof r.studentId === 'string' ? r.studentId : r.studentId._id);
  const sessOf = (r: Rec) => (typeof r.sessionId === 'string' ? r.sessionId : r.sessionId._id);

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
    const sessions = app.get<Model<SessionDocument>>(getModelToken(Session.name));

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (key: string, role: UserRole, extra: Record<string, unknown> = {}) => ({
      name: key,
      email: `${key}@att-test.com`,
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
      mk('student3', UserRole.Student),
      mk('student4', UserRole.Student),
    ]);
    for (const u of created) ids[u.name] = u._id.toString();
    const parents = await users.create([
      mk('parent1', UserRole.Parent, { childrenIds: [ids.student1] }),
      mk('parent2', UserRole.Parent, { childEmail: 'student2@att-test.com' }),
    ]);
    for (const u of parents) ids[u.name] = u._id.toString();

    const oid = (k: string) => new Types.ObjectId(ids[k]);
    const [c1, c2] = await classes.create([
      {
        name: 'Lớp 1',
        teacherId: oid('teacherA'),
        studentIds: [oid('student1'), oid('student3'), oid('student4')],
        enrollments: enrolledLongAgo([
          oid('student1'),
          oid('student3'),
          oid('student4'),
        ]),
      },
      {
        name: 'Lớp 2',
        teacherId: oid('teacherB'),
        studentIds: [oid('student2'), oid('student4')],
        enrollments: enrolledLongAgo([oid('student2'), oid('student4')]),
      },
    ]);
    ids.class1 = c1._id.toString();
    ids.class2 = c2._id.toString();

    const past = (days: number) => new Date(Date.now() - days * DAY);
    const mkSession = (
      classId: Types.ObjectId,
      start: Date,
      status: string,
      teacherId?: Types.ObjectId,
    ) => ({
      classId,
      teacherId,
      startTime: start,
      endTime: new Date(start.getTime() + HOUR),
      status,
      createdBy: oid('admin'),
    });
    const t1 = past(1);
    const tP = past(2);
    const t2 = past(3);
    const tSub = past(4);
    const [s1, sP, s2, sSub] = await sessions.create([
      mkSession(c1._id, t1, 'approved'),
      mkSession(c1._id, tP, 'pending'),
      mkSession(c2._id, t2, 'approved'),
      mkSession(c2._id, tSub, 'approved', oid('teacherA')),
    ]);
    ids.s1 = s1._id.toString();
    ids.sP = sP._id.toString();
    ids.s2 = s2._id.toString();
    ids.sSub = sSub._id.toString();
    dates.s1 = vnDate(t1);
    dates.s2 = vnDate(t2);
    dates.sSub = vnDate(tSub);
    dates.sSubIso = tSub.toISOString();
    dates.s2Iso = t2.toISOString();

    for (const key of [
      'admin',
      'teacherA',
      'teacherB',
      'student1',
      'student2',
      'parent1',
      'parent2',
    ]) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@att-test.com`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('POST /attendance', () => {
    it('GV lớp điểm danh HS trong lớp: 201, markedBy là GV', async () => {
      const res = await http()
        .post('/attendance')
        .set(as('teacherA'))
        .send({ sessionId: ids.s1, studentId: ids.student1, status: 'present' })
        .expect(201);
      expect(res.body.status).toBe('present');
      expect(res.body.markedBy).toBe(ids.teacherA);
      ids.rec1 = res.body._id;
    });

    it('GV không dạy lớp của buổi => 404', async () => {
      await http()
        .post('/attendance')
        .set(as('teacherA'))
        .send({ sessionId: ids.s2, studentId: ids.student2, status: 'present' })
        .expect(404);
    });

    it('HS không thuộc lớp của buổi => 404', async () => {
      await http()
        .post('/attendance')
        .set(as('teacherA'))
        .send({ sessionId: ids.s1, studentId: ids.student2, status: 'present' })
        .expect(404);
    });

    it('GV dạy thay điểm danh được buổi được gán', async () => {
      await http()
        .post('/attendance')
        .set(as('teacherA'))
        .send({ sessionId: ids.sSub, studentId: ids.student2, status: 'late' })
        .expect(201);
    });

    it('sessionId sai định dạng => 404', async () => {
      await http()
        .post('/attendance')
        .set(as('teacherA'))
        .send({ sessionId: 'abc', studentId: ids.student1, status: 'present' })
        .expect(404);
    });

    it('HS không được điểm danh => 403', async () => {
      await http()
        .post('/attendance')
        .set(as('student1'))
        .send({ sessionId: ids.s1, studentId: ids.student1, status: 'present' })
        .expect(403);
    });
  });

  describe('PATCH /attendance/:id', () => {
    it('GV khác lớp không sửa được, kể cả chỉ sửa ghi chú => 404', async () => {
      await http()
        .patch(`/attendance/${ids.rec1}`)
        .set(as('teacherB'))
        .send({ status: 'absent' })
        .expect(404);
      await http()
        .patch(`/attendance/${ids.rec1}`)
        .set(as('teacherB'))
        .send({ note: 'x' })
        .expect(404);
    });

    it('GV lớp sửa được', async () => {
      const res = await http()
        .patch(`/attendance/${ids.rec1}`)
        .set(as('teacherA'))
        .send({ status: 'late' })
        .expect(200);
      expect(res.body.status).toBe('late');
    });

    it('id sai định dạng => 404', async () => {
      await http().patch('/attendance/abc').set(as('teacherA')).send({ note: 'x' }).expect(404);
    });
  });

  describe('POST /attendance/timetable', () => {
    it('GV không dạy lớp => 404', async () => {
      await http()
        .post('/attendance/timetable')
        .set(as('teacherB'))
        .send({
          classId: ids.class1,
          date: new Date(Date.now() + 10 * DAY).toISOString(),
          records: [{ studentId: ids.student1, status: 'present' }],
        })
        .expect(404);
    });

    it('HS ngoài lớp bị bỏ qua và báo trong skippedStudentIds', async () => {
      const res = await http()
        .post('/attendance/timetable')
        .set(as('teacherA'))
        .send({
          classId: ids.class1,
          date: new Date(Date.now() + 10 * DAY).toISOString(),
          records: [
            { studentId: ids.student1, status: 'present' },
            { studentId: ids.student2, status: 'present' },
          ],
        })
        .expect(201);
      expect(res.body.skippedStudentIds).toEqual([ids.student2]);
      expect(res.body.attendanceRecords).toHaveLength(1);
      expect(sid(res.body.attendanceRecords[0])).toBe(ids.student1);
    });

    it('GV dạy thay điểm danh theo TKB vào đúng buổi được gán', async () => {
      const res = await http()
        .post('/attendance/timetable')
        .set(as('teacherA'))
        .send({
          classId: ids.class2,
          date: dates.sSubIso,
          records: [{ studentId: ids.student4, status: 'present' }],
        })
        .expect(201);
      expect(res.body.sessionId).toBe(ids.sSub);
      expect(res.body.skippedStudentIds).toEqual([]);
    });

    it('GV dạy thay không được điểm danh ngày không được gán => 404', async () => {
      await http()
        .post('/attendance/timetable')
        .set(as('teacherA'))
        .send({
          classId: ids.class2,
          date: dates.s2Iso,
          records: [{ studentId: ids.student2, status: 'present' }],
        })
        .expect(404);
    });

    it('classId sai định dạng => 404', async () => {
      await http()
        .post('/attendance/timetable')
        .set(as('teacherA'))
        .send({ classId: 'abc', date: new Date().toISOString(), records: [] })
        .expect(404);
    });
  });

  describe('GET /attendance?sessionId & /attendance/session/:id', () => {
    it('GV lớp thấy cả lớp, kể cả bản tự đánh vắng của buổi đã duyệt', async () => {
      const res = await http()
        .get('/attendance')
        .query({ sessionId: ids.s1 })
        .set(as('teacherA'))
        .expect(200);
      const byStudent = new Map((res.body as Rec[]).map((r) => [sid(r), r]));
      expect([...byStudent.keys()].sort()).toEqual(
        [ids.student1, ids.student3, ids.student4].sort(),
      );
      expect(byStudent.get(ids.student3)!.status).toBe('absent');
      expect(byStudent.get(ids.student3)!.source).toBe('auto');
    });

    it('HS chỉ thấy bản ghi của mình', async () => {
      const res = await http()
        .get('/attendance')
        .query({ sessionId: ids.s1 })
        .set(as('student1'))
        .expect(200);
      expect((res.body as Rec[]).map(sid)).toEqual([ids.student1]);
    });

    it('PH chỉ thấy bản ghi của con', async () => {
      const res = await http()
        .get(`/attendance/session/${ids.s1}`)
        .set(as('parent1'))
        .expect(200);
      expect((res.body as Rec[]).map(sid)).toEqual([ids.student1]);
      expect(res.body[0].studentId.email).toBeUndefined();
    });

    it('HS/PH/GV ngoài lớp => 404', async () => {
      await http().get('/attendance').query({ sessionId: ids.s1 }).set(as('student2')).expect(404);
      await http().get(`/attendance/session/${ids.s1}`).set(as('parent2')).expect(404);
      await http().get(`/attendance/session/${ids.s1}`).set(as('teacherB')).expect(404);
    });

    it('sessionId sai định dạng => 404', async () => {
      await http().get('/attendance/session/abc').set(as('admin')).expect(404);
    });

    it('(b) buổi chưa duyệt không tự đánh vắng', async () => {
      const res = await http()
        .get(`/attendance/session/${ids.sP}`)
        .set(as('admin'))
        .expect(200);
      expect(res.body).toEqual([]);
    });
  });

  describe('GET /attendance?studentId', () => {
    it('HS không truyền studentId => lấy của mình', async () => {
      const res = await http().get('/attendance').set(as('student1')).expect(200);
      expect(res.body.length).toBeGreaterThan(0);
      expect(new Set((res.body as Rec[]).map(sid))).toEqual(new Set([ids.student1]));
    });

    it('HS xem HS khác => 404', async () => {
      await http()
        .get('/attendance')
        .query({ studentId: ids.student3 })
        .set(as('student1'))
        .expect(404);
    });

    it('PH xem con được, xem HS khác => 404', async () => {
      await http()
        .get('/attendance')
        .query({ studentId: ids.student1 })
        .set(as('parent1'))
        .expect(200);
      await http()
        .get('/attendance')
        .query({ studentId: ids.student2 })
        .set(as('parent1'))
        .expect(404);
    });

    it('GV không dạy HS => 404', async () => {
      await http()
        .get('/attendance')
        .query({ studentId: ids.student1 })
        .set(as('teacherB'))
        .expect(404);
    });

    it('GV chỉ thấy bản ghi của buổi thuộc lớp mình dạy hoặc dạy thay', async () => {
      const admin = await http()
        .get('/attendance')
        .query({ studentId: ids.student4 })
        .set(as('admin'))
        .expect(200);
      expect(new Set((admin.body as Rec[]).map(sessOf))).toEqual(
        new Set([ids.s1, ids.s2, ids.sSub]),
      );

      const teacherA = await http()
        .get('/attendance')
        .query({ studentId: ids.student4 })
        .set(as('teacherA'))
        .expect(200);
      expect(new Set((teacherA.body as Rec[]).map(sessOf))).toEqual(
        new Set([ids.s1, ids.sSub]),
      );
    });
  });

  describe('GET /attendance/statistics & /attendance/streak', () => {
    it('HS không truyền studentId => thống kê của mình', async () => {
      const res = await http().get('/attendance/statistics').set(as('student1')).expect(200);
      expect(res.body.total).toBeGreaterThan(0);
    });

    it('HS xem thống kê HS khác => 404', async () => {
      await http()
        .get('/attendance/statistics')
        .query({ studentId: ids.student2 })
        .set(as('student1'))
        .expect(404);
    });

    it('PH liên kết qua childEmail xem được thống kê con', async () => {
      await http()
        .get('/attendance/statistics')
        .query({ studentId: ids.student2 })
        .set(as('parent2'))
        .expect(200);
    });

    it('Thống kê của GV chỉ tính buổi lớp mình', async () => {
      const admin = await http()
        .get('/attendance/statistics')
        .query({ studentId: ids.student4 })
        .set(as('admin'))
        .expect(200);
      const teacherB = await http()
        .get('/attendance/statistics')
        .query({ studentId: ids.student4 })
        .set(as('teacherB'))
        .expect(200);
      // HS 4 học cả 2 lớp: admin thấy s1, s2, sSub; GV B chỉ thấy 2 buổi lớp 2.
      expect(admin.body.total).toBe(3);
      expect(teacherB.body.total).toBe(2);
    });

    it('studentId sai định dạng => 404', async () => {
      await http()
        .get('/attendance/statistics')
        .query({ studentId: 'xyz' })
        .set(as('admin'))
        .expect(404);
    });

    it('streak: chỉ người được xem HS', async () => {
      await http()
        .get('/attendance/streak')
        .query({ studentId: ids.student2 })
        .set(as('student1'))
        .expect(404);
      await http()
        .get('/attendance/streak')
        .query({ studentId: ids.student2 })
        .set(as('student2'))
        .expect(200);
    });
  });

  /**
   * Màn Chuyên cần HS/PH: excused, rate mới, lọc classId, from/to.
   * HS 5 học Lớp 1 và Lớp 4 (GV A). Lớp 4 có 4 buổi đã duyệt đã qua với 4 trạng thái khác nhau.
   * Ở Lớp 1, buổi s1 đã qua nên HS 5 bị tự đánh vắng => tổng 5 buổi.
   */
  describe('Thống kê và lọc cho màn Chuyên cần', () => {
    const days = { present: 30, late: 20, excused: 10, absent: 5 };

    beforeAll(async () => {
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      const classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));
      const sessions = app.get<Model<SessionDocument>>(getModelToken(Session.name));
      const attendance = app.get<Model<AttendanceDocument>>(getModelToken(Attendance.name));

      const [s5] = await users.create([
        {
          name: 'student5',
          email: 'student5@att-test.com',
          passwordHash: await bcrypt.hash(PASSWORD, 10),
          role: UserRole.Student,
          status: UserStatus.Active,
        },
      ]);
      ids.student5 = s5._id.toString();
      await classes.updateOne(
        { _id: ids.class1 },
        {
          $addToSet: { studentIds: s5._id },
          $push: { enrollments: { $each: enrolledLongAgo([s5._id]) } },
        },
      );
      const c4 = await classes.create({
        name: 'Lớp 4',
        teacherId: new Types.ObjectId(ids.teacherA),
        studentIds: [s5._id],
        enrollments: enrolledLongAgo([s5._id]),
      });
      ids.class4 = c4._id.toString();

      for (const [status, d] of Object.entries(days)) {
        const start = new Date(Date.now() - d * DAY);
        const s = await sessions.create({
          classId: c4._id,
          startTime: start,
          endTime: new Date(start.getTime() + HOUR),
          status: 'approved',
          createdBy: new Types.ObjectId(ids.admin),
        });
        dates[`c4_${status}`] = vnDate(start);
        await attendance.create({
          sessionId: s._id,
          studentId: s5._id,
          status,
          source: 'manual',
          markedBy: new Types.ObjectId(ids.teacherA),
        });
      }

      const res = await http()
        .post('/auth/login')
        .send({ email: 'student5@att-test.com', password: PASSWORD })
        .expect(201);
      tokens.student5 = res.body.accessToken;
    });

    it('statistics có excused; rate = (có mặt + muộn) / tổng, có phép vẫn ở mẫu số', async () => {
      const res = await http()
        .get('/attendance/statistics')
        .query({ classId: ids.class4 })
        .set(as('student5'))
        .expect(200);
      expect(res.body).toEqual({
        present: 1,
        late: 1,
        excused: 1,
        absent: 1,
        total: 4,
        rate: 50,
      });
    });

    it('statistics không truyền classId: tính mọi lớp (thêm buổi tự vắng ở Lớp 1)', async () => {
      const res = await http().get('/attendance/statistics').set(as('student5')).expect(200);
      expect(res.body).toMatchObject({ absent: 2, total: 5, rate: 40 });
    });

    it('classId sai quyền => 404 (HS ngoài lớp, PH không có con trong lớp); id sai => 404', async () => {
      await http()
        .get('/attendance/statistics')
        .query({ classId: ids.class2 })
        .set(as('student5'))
        .expect(404);
      await http()
        .get('/attendance/statistics')
        .query({ studentId: ids.student1, classId: ids.class2 })
        .set(as('parent1'))
        .expect(404);
      await http()
        .get('/attendance/statistics')
        .query({ studentId: ids.student1, classId: ids.class1 })
        .set(as('parent1'))
        .expect(200);
      await http()
        .get('/attendance')
        .query({ classId: 'abc' })
        .set(as('student5'))
        .expect(404);
    });

    it('GET /attendance không tham số lọc: giữ hành vi cũ (mọi buổi)', async () => {
      const res = await http().get('/attendance').set(as('student5')).expect(200);
      expect(res.body).toHaveLength(5);
    });

    it('GET /attendance from/to (ngày VN theo giờ bắt đầu buổi) + classId', async () => {
      const res = await http()
        .get('/attendance')
        .query({ classId: ids.class4, from: dates.c4_late, to: dates.c4_excused })
        .set(as('student5'))
        .expect(200);
      expect((res.body as Rec[]).map((r) => r.status).sort()).toEqual(['excused', 'late']);

      // Chỉ from: từ ngày đó tới nay.
      const open = await http()
        .get('/attendance')
        .query({ classId: ids.class4, from: dates.c4_excused })
        .set(as('student5'))
        .expect(200);
      expect((open.body as Rec[]).map((r) => r.status).sort()).toEqual(['absent', 'excused']);
    });

    it('from/to sai => 400 có code', async () => {
      const bad = await http()
        .get('/attendance')
        .query({ from: 'abc' })
        .set(as('student5'))
        .expect(400);
      expect(bad.body.code).toBe('ATTENDANCE_INVALID_DATE');

      const reversed = await http()
        .get('/attendance')
        .query({ from: '2026-12-10', to: '2026-12-01' })
        .set(as('student5'))
        .expect(400);
      expect(reversed.body.code).toBe('ATTENDANCE_INVALID_RANGE');

      const tooLong = await http()
        .get('/attendance')
        .query({ from: '2025-01-01', to: '2026-12-31' })
        .set(as('student5'))
        .expect(400);
      expect(tooLong.body.code).toBe('ATTENDANCE_RANGE_TOO_LARGE');
    });
  });

  describe('GET /attendance/by-class-date', () => {
    it('GV lớp xem được', async () => {
      const res = await http()
        .get('/attendance/by-class-date')
        .query({ classId: ids.class1, date: dates.s1 })
        .set(as('teacherA'))
        .expect(200);
      expect((res.body as Rec[]).every((r) => sessOf(r) === ids.s1)).toBe(true);
      // HS 1, 3, 4 và HS 5 (được thêm vào Lớp 1 ở nhóm "Thống kê và lọc").
      expect(res.body.length).toBe(4);
    });

    it('GV không dạy lớp => 404', async () => {
      await http()
        .get('/attendance/by-class-date')
        .query({ classId: ids.class1, date: dates.s1 })
        .set(as('teacherB'))
        .expect(404);
    });

    it('GV dạy thay chỉ xem được ngày được gán', async () => {
      const res = await http()
        .get('/attendance/by-class-date')
        .query({ classId: ids.class2, date: dates.sSub })
        .set(as('teacherA'))
        .expect(200);
      expect((res.body as Rec[]).every((r) => sessOf(r) === ids.sSub)).toBe(true);
      await http()
        .get('/attendance/by-class-date')
        .query({ classId: ids.class2, date: dates.s2 })
        .set(as('teacherA'))
        .expect(404);
    });

    it('classId sai định dạng => 404; HS => 403', async () => {
      await http()
        .get('/attendance/by-class-date')
        .query({ classId: 'abc', date: dates.s1 })
        .set(as('admin'))
        .expect(404);
      await http()
        .get('/attendance/by-class-date')
        .query({ classId: ids.class1, date: dates.s1 })
        .set(as('student1'))
        .expect(403);
    });
  });
});
