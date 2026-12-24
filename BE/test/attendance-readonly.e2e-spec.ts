/**
 * GET điểm danh chỉ đọc: buổi đã duyệt, đã kết thúc mà HS chưa được điểm danh vẫn hiện
 * "vắng tự động" (bản ghi tạm, virtual: true) nhưng không ghi gì vào DB. Cron
 * attendance-scan là nơi duy nhất ghi; sau khi cron chạy, người dùng thấy cùng kết quả.
 */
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
  Notification,
  NotificationDocument,
} from '../src/notifications/schemas/notification.schema';
import { AttendanceService } from '../src/attendance/attendance.service';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { vnDateKey } from '../src/utils/vn-time';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

type Row = {
  _id: string;
  status: string;
  source?: string;
  virtual?: boolean;
  studentId: { _id: string; name: string; email?: string } | string | null;
  sessionId: { _id: string; classId?: { name: string } | null } | string;
};

describe('Attendance GET chỉ đọc + cron ghi vắng tự động (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let userModel: Model<UserDocument>;
  let attendanceModel: Model<AttendanceDocument>;
  let notificationModel: Model<NotificationDocument>;
  let attendanceService: AttendanceService;

  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let classId: string;
  let sPast: string; // đã duyệt, kết thúc 3 giờ trước, chưa ai điểm danh
  let sMarked: string; // đã duyệt, 3 ngày trước, chỉ HS A có mặt
  let sPending: string; // chờ duyệt, đã qua: không tự đánh vắng
  let sFuture: string; // đã duyệt, chưa diễn ra
  let pastDate: string;

  const http = () => request(app.getHttpServer());
  const get = (who: string, url: string) =>
    http().get(url).set('Authorization', `Bearer ${tokens[who]}`);

  /** Toàn bộ collection điểm danh, để so trước/sau. */
  const snapshot = async () =>
    JSON.stringify(await attendanceModel.find().sort({ _id: 1 }).lean().exec());

  const studentOf = (r: Row) =>
    typeof r.studentId === 'object' && r.studentId
      ? r.studentId._id
      : r.studentId;

  /** Gọi mọi GET điểm danh, trả về body để so sánh. */
  const callAllGets = async () => {
    const out: Record<string, unknown> = {};
    const calls: Array<[string, string, string]> = [
      ['sessionTeacher', 'teacher', `/attendance/session/${sPast}`],
      ['sessionStudentA', 'studentA', `/attendance/session/${sPast}`],
      ['sessionParent', 'parent', `/attendance/session/${sPast}`],
      ['sessionQuery', 'admin', `/attendance?sessionId=${sMarked}`],
      ['pending', 'teacher', `/attendance/session/${sPending}`],
      ['future', 'teacher', `/attendance/session/${sFuture}`],
      ['studentA', 'studentA', '/attendance'],
      ['studentB', 'admin', `/attendance?studentId=${ids.studentB}`],
      [
        'byClassDate',
        'teacher',
        `/attendance/by-class-date?classId=${classId}&date=${pastDate}`,
      ],
      ['statsA', 'parent', `/attendance/statistics?studentId=${ids.studentA}`],
      ['statsB', 'teacher', `/attendance/statistics?studentId=${ids.studentB}`],
      [
        'statsBClass',
        'teacher',
        `/attendance/statistics?studentId=${ids.studentB}&classId=${classId}`,
      ],
      ['streakA', 'studentA', '/attendance/streak'],
      ['streakB', 'admin', `/attendance/streak?studentId=${ids.studentB}`],
    ];
    for (const [key, who, url] of calls) {
      const res = await get(who, url);
      expect({ key, status: res.status }).toEqual({ key, status: 200 });
      out[key] = res.body;
    }
    return out;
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
    app.useGlobalPipes(new ValidationPipe());
    await app.init();

    userModel = app.get(getModelToken(User.name));
    const classModel: Model<ClassDocument> = app.get(
      getModelToken(ClassEntity.name),
    );
    const sessionModel: Model<SessionDocument> = app.get(
      getModelToken(Session.name),
    );
    attendanceModel = app.get(getModelToken(Attendance.name));
    notificationModel = app.get(getModelToken(Notification.name));
    attendanceService = app.get(AttendanceService);
    await attendanceModel.init();

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const mk = async (key: string, role: UserRole, extra = {}) => {
      const u = await userModel.create({
        name: `User ${key}`,
        email: `${key.toLowerCase()}@readonly.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
        ...extra,
      });
      ids[key] = u._id.toString();
    };
    await mk('admin', UserRole.Admin);
    await mk('teacher', UserRole.Teacher);
    await mk('studentA', UserRole.Student);
    await mk('studentB', UserRole.Student);
    await mk('parent', UserRole.Parent, { childrenIds: [ids.studentA] });

    for (const key of Object.keys(ids)) {
      const res = await http()
        .post('/auth/login')
        .send({
          email: `${key.toLowerCase()}@readonly.test`,
          password: 'Test123!',
        });
      tokens[key] = res.body.accessToken;
      expect(tokens[key]).toBeTruthy();
    }

    const cls = await classModel.create({
      name: 'Lớp chỉ đọc',
      subject: 'Toán',
      teacherId: ids.teacher,
      studentIds: [ids.studentA, ids.studentB],
      // HS vào lớp từ trước mọi buổi trong test (mốc vào lớp chắc chắn).
      enrollments: [ids.studentA, ids.studentB].map((studentId) => ({
        studentId,
        enrolledAt: new Date(Date.now() - 365 * DAY),
        enrolledAtSource: 'exact',
      })),
    });
    classId = cls._id.toString();

    const now = Date.now();
    const mkSession = async (start: number, status: string) =>
      (
        await sessionModel.create({
          classId: cls._id,
          teacherId: new Types.ObjectId(ids.teacher),
          startTime: new Date(start),
          endTime: new Date(start + HOUR),
          status,
          createdBy: new Types.ObjectId(ids.admin),
        })
      )._id.toString();
    // Ngoài cửa sổ 60 phút của cron => chỉ bước bù (backfill) mới ghi, không thông báo.
    sPast = await mkSession(now - 4 * HOUR, 'approved');
    sMarked = await mkSession(now - 3 * DAY, 'approved');
    sPending = await mkSession(now - 2 * DAY, 'pending');
    sFuture = await mkSession(now + DAY, 'approved');
    pastDate = vnDateKey(new Date(now - 4 * HOUR));

    await attendanceModel.create({
      sessionId: new Types.ObjectId(sMarked),
      studentId: new Types.ObjectId(ids.studentA),
      status: 'present',
      markedBy: new Types.ObjectId(ids.teacher),
      source: 'manual',
    });
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  let before: Record<string, unknown>;

  it('mọi GET điểm danh không ghi gì vào DB', async () => {
    const snap = await snapshot();
    expect(await attendanceModel.countDocuments()).toBe(1);

    before = await callAllGets();
    // Gọi lại lần 2 vẫn không ghi.
    await callAllGets();

    expect(await snapshot()).toBe(snap);
    expect(await attendanceModel.countDocuments()).toBe(1);
  });

  it('người dùng vẫn thấy vắng tự động như trước (bản ghi tạm)', () => {
    const teacherRows = before.sessionTeacher as Row[];
    expect(teacherRows).toHaveLength(2);
    for (const r of teacherRows) {
      expect(r).toMatchObject({
        status: 'absent',
        source: 'auto',
        virtual: true,
      });
      // GV thấy tên + email, như populate cũ.
      expect(r.studentId).toMatchObject({ name: expect.any(String) });
      expect((r.studentId as { email?: string }).email).toBeDefined();
    }
    expect(teacherRows.map(studentOf).sort()).toEqual(
      [ids.studentA, ids.studentB].sort(),
    );

    // HS / PH chỉ thấy bản ghi của mình / của con, không lộ email.
    for (const key of ['sessionStudentA', 'sessionParent']) {
      const rows = before[key] as Row[];
      expect(rows).toHaveLength(1);
      expect(studentOf(rows[0])).toBe(ids.studentA);
      expect((rows[0].studentId as { email?: string }).email).toBeUndefined();
    }

    // Buổi có 1 bản ghi thật + 1 bản tạm.
    const marked = before.sessionQuery as Row[];
    expect(marked).toHaveLength(2);
    expect(marked.find((r) => studentOf(r) === ids.studentA)).toMatchObject({
      status: 'present',
    });
    expect(marked.find((r) => studentOf(r) === ids.studentB)).toMatchObject({
      status: 'absent',
      virtual: true,
    });

    // Buổi chờ duyệt / chưa diễn ra: không tự đánh vắng.
    expect(before.pending).toEqual([]);
    expect(before.future).toEqual([]);

    // Lịch sử của HS: bản tạm có buổi + tên lớp populate như bản ghi thật.
    const historyA = before.studentA as Row[];
    expect(historyA).toHaveLength(2);
    const virtualA = historyA.find((r) => r.virtual)!;
    expect(virtualA.sessionId).toMatchObject({
      _id: sPast,
      classId: { name: 'Lớp chỉ đọc' },
    });
    expect(before.studentB as Row[]).toHaveLength(2);

    expect((before.byClassDate as Row[]).length).toBe(2);

    expect(before.statsA).toEqual({
      present: 1,
      absent: 1,
      late: 0,
      excused: 0,
      total: 2,
      rate: 50,
    });
    expect(before.statsB).toMatchObject({ absent: 2, total: 2, rate: 0 });
    expect(before.statsBClass).toEqual(before.statsB);
    expect(before.streakA).toMatchObject({
      currentStreak: 0,
      totalSessions: 2,
    });
    expect(before.streakB).toMatchObject({
      currentStreak: 0,
      totalPresent: 0,
      totalSessions: 2,
    });
  });

  it('PATCH với _id của bản ghi tạm => 404', async () => {
    const rows = before.sessionTeacher as Row[];
    const res = await http()
      .patch(`/attendance/${rows[0]._id}`)
      .set('Authorization', `Bearer ${tokens.teacher}`)
      .send({ status: 'present' });
    expect(res.status).toBe(404);
  });

  it('cron ghi vắng tự động (bù buổi cũ, không thông báo); GET sau đó cho cùng kết quả', async () => {
    const notifications = await notificationModel.countDocuments();
    await attendanceService.runAttendanceScan();

    const auto = await attendanceModel.find({ source: 'auto' }).lean();
    expect(
      auto
        .map((r) => `${r.sessionId.toString()}_${r.studentId.toString()}`)
        .sort(),
    ).toEqual(
      [
        `${sPast}_${ids.studentA}`,
        `${sPast}_${ids.studentB}`,
        `${sMarked}_${ids.studentB}`,
      ].sort(),
    );
    expect(auto.every((r) => r.status === 'absent')).toBe(true);
    // Buổi cũ hơn cửa sổ 60 phút: bù dữ liệu, không gửi cảnh báo.
    expect(await notificationModel.countDocuments()).toBe(notifications);

    // Chạy lại không tạo thêm.
    await attendanceService.runAttendanceScan();
    expect(await attendanceModel.countDocuments()).toBe(4);

    const after = await callAllGets();
    const rows = after.sessionTeacher as Row[];
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.status === 'absent' && !r.virtual)).toBe(true);
    for (const key of [
      'statsA',
      'statsB',
      'statsBClass',
      'streakA',
      'streakB',
    ]) {
      expect({ key, v: after[key] }).toEqual({ key, v: before[key] });
    }
    expect((after.studentA as Row[]).length).toBe(2);
    expect((after.byClassDate as Row[]).length).toBe(2);
    expect(after.pending).toEqual([]);
  });
});
