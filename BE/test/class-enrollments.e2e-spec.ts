/**
 * Ngày vào lớp (classes.enrollments): buổi diễn ra trước khi HS vào lớp không bị tính /
 * ghi vắng tự động. Gồm: ghi ngày khi thêm / bỏ / chuyển HS, mốc suy cho dữ liệu cũ,
 * cron (cửa sổ 60 phút + bù 30 ngày chỉ ghi cho mốc chắc chắn) và script backfill.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { Db } from 'mongodb';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import {
  ClassEntity,
  ClassDocument,
} from '../src/classes/schemas/class.schema';
import {
  Session,
  SessionDocument,
} from '../src/sessions/schemas/session.schema';
import {
  Attendance,
  AttendanceDocument,
} from '../src/attendance/schemas/attendance.schema';
import {
  ApprovalRequest,
  ApprovalRequestDocument,
} from '../src/approvals/schemas/approval-request.schema';
import { AttendanceService } from '../src/attendance/attendance.service';
import { ClassesService } from '../src/classes/classes.service';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { runEnrollmentBackfill } from '../src/scripts/backfill-class-enrollments';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

type Row = { _id: string; status: string; virtual?: boolean; sessionId: unknown };

describe('Ngày vào lớp + vắng tự động (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let userModel: Model<UserDocument>;
  let classModel: Model<ClassDocument>;
  let sessionModel: Model<SessionDocument>;
  let attendanceModel: Model<AttendanceDocument>;
  let approvalModel: Model<ApprovalRequestDocument>;
  let attendanceService: AttendanceService;
  let classesService: ClassesService;
  let db: Db;
  let adminToken: string;
  let adminId: string;

  const http = () => request(app.getHttpServer());
  const asAdmin = (req: request.Test) =>
    req.set('Authorization', `Bearer ${adminToken}`);

  let seq = 0;
  /** HS có tài khoản tạo `ageDays` ngày trước. */
  const mkStudent = async (ageDays = 365) => {
    seq += 1;
    const u = await userModel.create({
      name: `HS ${seq}`,
      email: `hs${seq}@enroll.test`,
      passwordHash: 'x',
      role: UserRole.Student,
      status: UserStatus.Active,
    });
    await userModel.collection.updateOne(
      { _id: u._id },
      { $set: { createdAt: new Date(Date.now() - ageDays * DAY) } },
    );
    return u._id.toString();
  };

  const mkClass = async (name: string, extra: Record<string, unknown> = {}) =>
    (await classModel.create({ name, ...extra }))._id.toString();

  const mkSession = async (classId: string, start: number, minutes = 60) =>
    (
      await sessionModel.create({
        classId: new Types.ObjectId(classId),
        startTime: new Date(start),
        endTime: new Date(start + minutes * MIN),
        status: 'approved',
        createdBy: new Types.ObjectId(adminId),
      })
    )._id.toString();

  const enrollmentOf = async (classId: string, studentId: string) => {
    const cls = await classModel.findById(classId).select('+enrollments').lean().exec();
    return (cls?.enrollments ?? []).find(
      (r) => String(r.studentId) === studentId,
    );
  };

  const setEnrolledAt = (classId: string, studentId: string, at: Date) =>
    classModel.collection.updateOne(
      {
        _id: new Types.ObjectId(classId),
        'enrollments.studentId': new Types.ObjectId(studentId),
      },
      { $set: { 'enrollments.$.enrolledAt': at } },
    );

  const sessionIdOf = (r: Row) =>
    typeof r.sessionId === 'object' && r.sessionId
      ? String((r.sessionId as { _id: unknown })._id)
      : String(r.sessionId);

  const autoRecords = (studentId: string) =>
    attendanceModel
      .find({ studentId: new Types.ObjectId(studentId), source: 'auto' })
      .lean()
      .exec();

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
    app.useGlobalPipes(new ValidationPipe());
    await app.init();

    userModel = app.get(getModelToken(User.name));
    classModel = app.get(getModelToken(ClassEntity.name));
    sessionModel = app.get(getModelToken(Session.name));
    attendanceModel = app.get(getModelToken(Attendance.name));
    approvalModel = app.get(getModelToken(ApprovalRequest.name));
    attendanceService = app.get(AttendanceService);
    classesService = app.get(ClassesService);
    db = app.get<Connection>(getConnectionToken()).db as unknown as Db;
    await attendanceModel.init();

    const admin = await userModel.create({
      name: 'Admin',
      email: 'admin@enroll.test',
      passwordHash: await bcrypt.hash('Test123!', 10),
      role: UserRole.Admin,
      status: UserStatus.Active,
    });
    adminId = admin._id.toString();
    const res = await http()
      .post('/auth/login')
      .send({ email: 'admin@enroll.test', password: 'Test123!' });
    adminToken = res.body.accessToken;
    expect(adminToken).toBeTruthy();
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('ghi ngày vào lớp qua API lớp học', () => {
    it('tạo lớp kèm HS: mỗi HS có dòng exact', async () => {
      const [a, b] = [await mkStudent(), await mkStudent()];
      const res = await asAdmin(http().post('/classes')).send({
        name: 'Lớp tạo mới',
        studentIds: [a, b],
      });
      expect(res.status).toBe(201);
      for (const sid of [a, b]) {
        const row = await enrollmentOf(res.body._id, sid);
        expect(row?.enrolledAtSource).toBe('exact');
        expect(Date.now() - new Date(row!.enrolledAt).getTime()).toBeLessThan(
          MIN,
        );
      }
      // Ngày vào lớp không lộ ra API đọc lớp (HS/PH không thấy ngày vào lớp của bạn).
      const detail = await asAdmin(http().get(`/classes/${res.body._id}`));
      expect(detail.status).toBe(200);
      expect(detail.body.enrollments).toBeUndefined();
      const list = await asAdmin(http().get('/classes'));
      expect(
        (list.body as Array<{ enrollments?: unknown }>).every(
          (c) => c.enrollments === undefined,
        ),
      ).toBe(true);
    });

    it('client không tự ghi được enrollments', async () => {
      const a = await mkStudent();
      const res = await asAdmin(http().post('/classes')).send({
        name: 'Lớp gửi enrollments',
        studentIds: [a],
        enrollments: [
          { studentId: a, enrolledAt: '2000-01-01', enrolledAtSource: 'exact' },
        ],
      });
      // ValidationPipe của test không whitelist; server vẫn tự ghi ngày của mình.
      if (res.status === 201) {
        const row = await enrollmentOf(res.body._id, a);
        expect(new Date(row!.enrolledAt).getFullYear()).not.toBe(2000);
      } else {
        expect(res.status).toBe(400);
      }
    });

    it('PATCH thay danh sách: HS cũ giữ ngày, HS mới ngày hôm nay, HS bị bỏ thì xoá dòng', async () => {
      const [keep, drop, add] = [
        await mkStudent(),
        await mkStudent(),
        await mkStudent(),
      ];
      const legacy = await mkStudent();
      const classId = await mkClass('Lớp PATCH', {
        studentIds: [keep, drop, legacy].map((id) => new Types.ObjectId(id)),
        enrollments: [keep, drop].map((id) => ({
          studentId: new Types.ObjectId(id),
          enrolledAt: new Date(Date.now() - 10 * DAY),
          enrolledAtSource: 'exact',
        })),
      });
      const res = await asAdmin(http().patch(`/classes/${classId}`)).send({
        studentIds: [keep, add, legacy],
      });
      expect(res.status).toBe(200);
      const keepRow = await enrollmentOf(classId, keep);
      expect(Date.now() - new Date(keepRow!.enrolledAt).getTime()).toBeGreaterThan(
        9 * DAY,
      );
      expect(await enrollmentOf(classId, drop)).toBeUndefined();
      expect((await enrollmentOf(classId, add))?.enrolledAtSource).toBe('exact');
      // HS cũ chưa có dòng: vẫn để trống (suy như trước), không bị gán ngày hôm nay.
      expect(await enrollmentOf(classId, legacy)).toBeUndefined();
    });

    it('bỏ ra rồi thêm lại: nhận mốc mới', async () => {
      const a = await mkStudent();
      const classId = await mkClass('Lớp thêm lại');
      expect(
        (await asAdmin(http().post(`/classes/${classId}/students`)).send({
          studentId: a,
        })).status,
      ).toBe(201);
      await setEnrolledAt(classId, a, new Date(Date.now() - 20 * DAY));
      expect(
        (await asAdmin(http().delete(`/classes/${classId}/students/${a}`)))
          .status,
      ).toBe(200);
      expect(await enrollmentOf(classId, a)).toBeUndefined();
      await asAdmin(http().post(`/classes/${classId}/students`)).send({
        studentId: a,
      });
      const row = await enrollmentOf(classId, a);
      expect(Date.now() - new Date(row!.enrolledAt).getTime()).toBeLessThan(MIN);
    });

    it('thêm nhiều HS: chỉ HS mới có dòng, HS cũ chưa có dòng giữ nguyên', async () => {
      const [legacy, fresh] = [await mkStudent(), await mkStudent()];
      const classId = await mkClass('Lớp bulk', {
        studentIds: [new Types.ObjectId(legacy)],
      });
      const res = await asAdmin(
        http().post(`/classes/${classId}/students/bulk`),
      ).send({ studentIds: [legacy, fresh] });
      expect(res.status).toBe(201);
      expect(await enrollmentOf(classId, legacy)).toBeUndefined();
      expect((await enrollmentOf(classId, fresh))?.enrolledAtSource).toBe(
        'exact',
      );
    });

    it('chuyển lớp: lớp đích tính từ lúc chuyển, lớp nguồn xoá dòng', async () => {
      const a = await mkStudent();
      const from = await mkClass('Lớp nguồn', {
        studentIds: [new Types.ObjectId(a)],
        enrollments: [
          {
            studentId: new Types.ObjectId(a),
            enrolledAt: new Date(Date.now() - 30 * DAY),
            enrolledAtSource: 'exact',
          },
        ],
      });
      const to = await mkClass('Lớp đích');
      await classesService.transferStudentBetweenClasses(from, to, a);
      expect(await enrollmentOf(from, a)).toBeUndefined();
      const row = await enrollmentOf(to, a);
      expect(row?.enrolledAtSource).toBe('exact');
      expect(Date.now() - new Date(row!.enrolledAt).getTime()).toBeLessThan(MIN);
    });
  });

  describe('HS vào lớp hôm qua không bị tính vắng các buổi trước đó', () => {
    let classId: string;
    let joined: string; // tài khoản tạo từ lâu, thêm vào lớp hôm qua
    let legacy: string; // dữ liệu cũ: không có dòng, mốc đoán = createdAt (2 ngày trước)
    let transferred: string; // dữ liệu cũ: không có dòng, duyệt chuyển vào 2 ngày trước
    let sOld: string; // 4 ngày trước
    let sMid: string; // 30 giờ trước (sau mốc đoán / mốc duyệt, trước khi "joined" vào)
    let sRecent: string; // vừa khoá điểm danh 30 phút trước (trong cửa sổ 60 phút của cron)

    beforeAll(async () => {
      joined = await mkStudent(365);
      legacy = await mkStudent(2);
      transferred = await mkStudent(365);
      classId = await mkClass('Lớp mốc vào lớp', {
        studentIds: [legacy, transferred].map((id) => new Types.ObjectId(id)),
      });
      await approvalModel.create({
        type: 'class_transfer',
        status: 'approved',
        metadata: {
          studentId: transferred,
          toClassId: classId,
          approvedAt: new Date(Date.now() - 2 * DAY),
        },
      });
      // Thêm qua API (ghi dòng exact) rồi lùi mốc về hôm qua.
      const res = await asAdmin(
        http().post(`/classes/${classId}/students`),
      ).send({ studentId: joined });
      expect(res.status).toBe(201);
      await setEnrolledAt(classId, joined, new Date(Date.now() - DAY));

      const now = Date.now();
      sOld = await mkSession(classId, now - 4 * DAY);
      sMid = await mkSession(classId, now - 30 * HOUR);
      sRecent = await mkSession(classId, now - 120 * MIN);
    });

    it('GET (bản ghi tạm) và thống kê chỉ tính buổi sau khi vào lớp', async () => {
      const list = await asAdmin(
        http().get(`/attendance?studentId=${joined}`),
      );
      expect(list.status).toBe(200);
      const sessions = (list.body as Row[]).map(sessionIdOf).sort();
      expect(sessions).toEqual([sRecent]);

      const stats = await asAdmin(
        http().get(`/attendance/statistics?studentId=${joined}`),
      );
      expect(stats.body).toMatchObject({ total: 1, absent: 1 });

      // Mốc đoán (createdAt 2 ngày trước): GET vẫn hiện tạm các buổi sau đó.
      const legacyStats = await asAdmin(
        http().get(`/attendance/statistics?studentId=${legacy}`),
      );
      expect(legacyStats.body).toMatchObject({ total: 2, absent: 2 });
      // Mốc duyệt chuyển lớp (2 ngày trước).
      const trStats = await asAdmin(
        http().get(`/attendance/statistics?studentId=${transferred}`),
      );
      expect(trStats.body).toMatchObject({ total: 2, absent: 2 });
    });

    it('by-class-date ngày của buổi cũ: không có bản tạm cho HS vào sau', async () => {
      const old = await sessionModel.findById(sOld).lean().exec();
      const date = old!.startTime.toISOString();
      const res = await asAdmin(
        http().get(
          `/attendance/by-class-date?classId=${classId}&date=${encodeURIComponent(date)}`,
        ),
      );
      expect(res.status).toBe(200);
      const students = (res.body as Array<{ studentId: unknown }>).map((r) =>
        typeof r.studentId === 'object' && r.studentId
          ? String((r.studentId as { _id: unknown })._id)
          : String(r.studentId),
      );
      expect(students).not.toContain(joined);
      expect(students).not.toContain(transferred);
      expect(students).not.toContain(legacy);
    });

    it('cron: cửa sổ 60 phút ghi mọi mốc, bù 30 ngày chỉ ghi mốc chắc chắn, không ghi buổi trước khi vào lớp', async () => {
      await attendanceService.runAttendanceScan(new Date());

      const sessionsOf = async (sid: string) =>
        (await autoRecords(sid)).map((r) => String(r.sessionId)).sort();

      // exact (hôm qua): chỉ buổi vừa kết thúc.
      expect(await sessionsOf(joined)).toEqual([sRecent]);
      // approval (2 ngày trước): buổi 30 giờ trước được bù + buổi vừa kết thúc.
      expect(await sessionsOf(transferred)).toEqual([sMid, sRecent].sort());
      // createdAt (mốc đoán): bù 30 ngày KHÔNG ghi buổi 30 giờ trước, chỉ ghi buổi vừa
      // kết thúc (cửa sổ 60 phút).
      expect(await sessionsOf(legacy)).toEqual([sRecent]);

      // Buổi 30 giờ trước của HS mốc đoán vẫn hiện tạm khi xem.
      const legacyStats = await asAdmin(
        http().get(`/attendance/statistics?studentId=${legacy}`),
      );
      expect(legacyStats.body).toMatchObject({ total: 2, absent: 2 });

      // Chạy lại không ghi thêm.
      await attendanceService.runAttendanceScan(new Date());
      expect(await sessionsOf(joined)).toEqual([sRecent]);
      expect(await sessionsOf(legacy)).toEqual([sRecent]);
    });
  });

  describe('script backfill-class-enrollments', () => {
    let classId: string;
    let viaCreatedAt: string;
    let viaApproval: string;
    let sBefore: string;
    let autoBeforeId: string;
    let manualBeforeId: string;

    beforeAll(async () => {
      viaCreatedAt = await mkStudent(3);
      viaApproval = await mkStudent(365);
      const ghost = new Types.ObjectId(); // còn trong studentIds nhưng không có tài khoản
      classId = await mkClass('Lớp script', {
        studentIds: [new Types.ObjectId(viaCreatedAt), new Types.ObjectId(viaApproval), ghost],
      });
      await approvalModel.create({
        type: 'class_transfer',
        status: 'approved',
        metadata: {
          studentId: viaApproval,
          toClassId: classId,
          approvedAt: new Date(Date.now() - 2 * DAY),
        },
      });
      sBefore = await mkSession(classId, Date.now() - 10 * DAY);
      // Bản vắng tự động lỡ ghi trước ngày vào lớp, và bản GV điểm danh cũng trước mốc.
      autoBeforeId = (
        await attendanceModel.create({
          sessionId: new Types.ObjectId(sBefore),
          studentId: new Types.ObjectId(viaCreatedAt),
          status: 'absent',
          source: 'auto',
        })
      )._id.toString();
      manualBeforeId = (
        await attendanceModel.create({
          sessionId: new Types.ObjectId(sBefore),
          studentId: new Types.ObjectId(viaApproval),
          status: 'absent',
          source: 'manual',
          markedBy: new Types.ObjectId(adminId),
        })
      )._id.toString();
    });

    const scriptRows = (r: Awaited<ReturnType<typeof runEnrollmentBackfill>>) =>
      r.rows.filter((x) => x.classId === classId);

    it('dry-run: báo cáo đúng, không ghi gì', async () => {
      const before = JSON.stringify(
        await classModel.findById(classId).select('+enrollments').lean().exec(),
      );
      const report = await runEnrollmentBackfill(db, {
        apply: false,
        fixAutoAbsent: true,
      });
      expect(report.mode).toBe('dry-run');
      const rows = scriptRows(report);
      expect(rows.find((r) => r.studentId === viaCreatedAt)?.enrolledAtSource).toBe(
        'createdAt',
      );
      expect(rows.find((r) => r.studentId === viaApproval)?.enrolledAtSource).toBe(
        'approval',
      );
      expect(report.summary.studentsWithoutAccount).toBeGreaterThanOrEqual(1);
      const toFix = report.autoAbsentBeforeEnrollment.map((x) => x.attendanceId);
      expect(toFix).toContain(autoBeforeId);
      expect(toFix).not.toContain(manualBeforeId);

      expect(
        JSON.stringify(await classModel.findById(classId).select('+enrollments').lean().exec()),
      ).toBe(before);
      expect(await attendanceModel.exists({ _id: autoBeforeId })).toBeTruthy();
    });

    it('--apply: ghi dòng, chỉ xoá bản auto; chạy lại không đổi gì', async () => {
      const report = await runEnrollmentBackfill(db, {
        apply: true,
        fixAutoAbsent: true,
      });
      expect(report.mode).toBe('apply');
      expect((await enrollmentOf(classId, viaCreatedAt))?.enrolledAtSource).toBe(
        'createdAt',
      );
      expect((await enrollmentOf(classId, viaApproval))?.enrolledAtSource).toBe(
        'approval',
      );
      expect(await attendanceModel.exists({ _id: autoBeforeId })).toBeNull();
      expect(await attendanceModel.exists({ _id: manualBeforeId })).toBeTruthy();
      expect(
        report.deletedAttendanceBackup.map((d) => d._id.toHexString()),
      ).toContain(autoBeforeId);

      const snapshot = JSON.stringify(
        await classModel.find().select('+enrollments').sort({ _id: 1 }).lean().exec(),
      );
      const again = await runEnrollmentBackfill(db, {
        apply: true,
        fixAutoAbsent: true,
      });
      expect(scriptRows(again)).toEqual([]);
      expect(again.summary.autoAbsentDeleted).toBe(0);
      expect(
        JSON.stringify(await classModel.find().select('+enrollments').sort({ _id: 1 }).lean().exec()),
      ).toBe(snapshot);
    });
  });
});
