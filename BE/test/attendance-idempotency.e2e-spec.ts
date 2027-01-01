/**
 * BE-08a: điểm danh không trùng khi gửi lại / gửi song song (hàng đợi offline của mobile),
 * cron chạy trên nhiều instance không gửi thông báo trùng, và BE-05: ngày giờ theo giờ VN
 * khi máy chủ chạy UTC.
 */
process.env.TZ = 'UTC';

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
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

describe('Attendance idempotency (BE-08a) + VN time (BE-05) (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let userModel: Model<UserDocument>;
  let classModel: Model<ClassDocument>;
  let sessionModel: Model<SessionDocument>;
  let attendanceModel: Model<AttendanceDocument>;
  let notificationModel: Model<NotificationDocument>;
  let attendanceService: AttendanceService;

  let adminToken: string;
  let teacherToken: string;
  let teacherId: string;
  let student1Id: string;
  let student2Id: string;
  let parentId: string;

  const http = () => request(app.getHttpServer());

  const createClass = async (name: string) => {
    const doc = await classModel.create({
      name,
      subject: 'Toán',
      teacherId,
      studentIds: [student1Id, student2Id],
      // HS vào lớp từ trước mọi buổi trong test (mốc vào lớp chắc chắn).
      enrollments: [student1Id, student2Id].map((studentId) => ({
        studentId,
        enrolledAt: new Date(Date.now() - 365 * 24 * 3600 * 1000),
        enrolledAtSource: 'exact',
      })),
      // Thứ 3 (dayOfWeek = 2) học 18:00-19:30
      schedule: [
        { dayOfWeek: 2, startTime: '18:00', endTime: '19:30', room: 'P1' },
      ],
    });
    return doc._id.toString();
  };

  const timetable = (body: Record<string, unknown>) =>
    http()
      .post('/attendance/timetable')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send(body);

  const records = (status = 'present') => [
    { studentId: student1Id, status },
    { studentId: student2Id, status },
  ];

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.JWT_EXPIRES_IN = '15m';
    process.env.REFRESH_EXPIRES_IN = '7d';
    delete process.env.ATTENDANCE_NOTIFY_ON_MARK;
    // Các buổi dưới đây dùng ngày cố định, không được khoá khi ngày đó đã qua quá 7 ngày.
    process.env.ATTENDANCE_EDIT_DAYS = '36500';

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
    notificationModel = app.get(getModelToken(Notification.name));
    attendanceService = app.get(AttendanceService);

    // Unique index phải có thật thì mới kiểm được chống trùng.
    await Promise.all([
      sessionModel.init(),
      attendanceModel.init(),
      notificationModel.init(),
    ]);

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const [admin, teacher, s1, s2] = await userModel.create([
      {
        name: 'Admin',
        email: 'admin@idem.test',
        passwordHash,
        role: UserRole.Admin,
        status: UserStatus.Active,
      },
      {
        name: 'Teacher',
        email: 'teacher@idem.test',
        passwordHash,
        role: UserRole.Teacher,
        status: UserStatus.Active,
      },
      {
        name: 'Học sinh A',
        email: 's1@idem.test',
        passwordHash,
        role: UserRole.Student,
        status: UserStatus.Active,
      },
      {
        name: 'Học sinh B',
        email: 's2@idem.test',
        passwordHash,
        role: UserRole.Student,
        status: UserStatus.Active,
      },
    ]);
    void admin;
    teacherId = teacher._id.toString();
    student1Id = s1._id.toString();
    student2Id = s2._id.toString();

    const parent = await userModel.create({
      name: 'Phụ huynh A',
      email: 'p1@idem.test',
      passwordHash,
      role: UserRole.Parent,
      status: UserStatus.Active,
      childrenIds: [student1Id],
    });
    parentId = parent._id.toString();

    adminToken = (
      await http()
        .post('/auth/login')
        .send({ email: 'admin@idem.test', password: 'Test123!' })
    ).body.accessToken;
    teacherToken = (
      await http()
        .post('/auth/login')
        .send({ email: 'teacher@idem.test', password: 'Test123!' })
    ).body.accessToken;
    expect(adminToken).toBeTruthy();
    expect(teacherToken).toBeTruthy();
  }, 120000);

  afterAll(async () => {
    delete process.env.ATTENDANCE_NOTIFY_ON_MARK;
    delete process.env.ATTENDANCE_EDIT_DAYS;
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('gửi cùng payload 2 lần song song → đúng 1 buổi, mỗi học sinh 1 bản ghi', async () => {
    const classId = await createClass('Lớp song song');
    // Mobile sau MB-03: 12:00 giờ máy VN = 05:00Z
    const body = {
      classId,
      date: '2026-12-22T05:00:00.000Z',
      startTime: '18:00',
      records: records(),
    };

    const [a, b] = await Promise.all([timetable(body), timetable(body)]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.sessionId).toBe(b.body.sessionId);
    expect(a.body.matchedBy).toBe('exact');
    expect(a.body.startTime).toBe('18:00');

    const sessions = await sessionModel.find({ classId }).lean();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].dateKey).toBe('2026-12-22');
    expect(sessions[0].slotKey).toBe('18:00');
    expect(new Date(sessions[0].startTime).toISOString()).toBe(
      '2026-12-22T11:00:00.000Z',
    );

    expect(
      await attendanceModel.countDocuments({ sessionId: sessions[0]._id }),
    ).toBe(2);

    // Gửi lại lần 3 (hàng đợi offline) vẫn không sinh thêm gì.
    const c = await timetable(body);
    expect(c.status).toBe(201);
    expect(await sessionModel.countDocuments({ classId })).toBe(1);
    expect(
      await attendanceModel.countDocuments({ sessionId: sessions[0]._id }),
    ).toBe(2);
  });

  it('buổi 06:30 sáng và 18:00 tối lưu đúng ngày VN khi server chạy UTC; tạo trùng khung giờ → 409', async () => {
    // GV chung không được bận sẵn khung 18:00, kể cả lịch cố định của các lớp ở test trước.
    await Promise.all([sessionModel.deleteMany({}), classModel.deleteMany({})]);
    const classId = await createClass('Lớp sáng sớm');
    const create = (startIso: string, endIso: string) =>
      http()
        .post('/sessions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          classId,
          startTime: startIso,
          endTime: endIso,
          type: 'regular',
        });

    // 06:30 VN ngày 22/12 = 23:30Z ngày 21/12
    const morning = await create(
      '2026-12-21T23:30:00.000Z',
      '2026-12-22T01:00:00.000Z',
    );
    expect(morning.status).toBe(201);
    const evening = await create(
      '2026-12-22T11:00:00.000Z',
      '2026-12-22T12:30:00.000Z',
    );
    expect(evening.status).toBe(201);

    const saved = await sessionModel
      .find({ classId })
      .sort({ startTime: 1 })
      .lean();
    expect(saved.map((s) => [s.dateKey, s.slotKey])).toEqual([
      ['2026-12-22', '06:30'],
      ['2026-12-22', '18:00'],
    ]);

    const dup = await create(
      '2026-12-21T23:30:00.000Z',
      '2026-12-22T01:00:00.000Z',
    );
    expect(dup.status).toBe(409);

    // Điểm danh buổi sáng: khớp đúng buổi 06:30 của ngày 22/12, không lệch sang 21/12.
    const res = await timetable({
      classId,
      date: '2026-12-22',
      startTime: '6:30',
      records: records(),
    });
    expect(res.status).toBe(201);
    expect(res.body.matchedBy).toBe('exact');
    expect(res.body.sessionId).toBe(saved[0]._id.toString());
  });

  it('startTime lệch lịch → 2xx, quay về đoán theo ngày (fallback)', async () => {
    const classId = await createClass('Lớp đổi giờ');
    const created = await http()
      .post('/sessions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        classId,
        startTime: '2026-12-23T11:00:00.000Z',
        endTime: '2026-12-23T12:30:00.000Z',
        type: 'regular',
      });
    expect(created.status).toBe(201);

    const res = await timetable({
      classId,
      date: '2026-12-23',
      startTime: '07:00',
      records: records(),
    });
    expect(res.status).toBe(201);
    expect(res.body.matchedBy).toBe('fallback');
    expect(res.body.needsReview).toBe(false);
    expect(res.body.sessionId).toBe(created.body._id);
    expect(await sessionModel.countDocuments({ classId })).toBe(1);
  });

  it('startTime sai định dạng không bị từ chối', async () => {
    const classId = await createClass('Lớp giờ sai định dạng');
    const res = await timetable({
      classId,
      date: '2026-12-22',
      startTime: 'abc',
      records: records(),
    });
    expect(res.status).toBe(201);
    // Không có giờ hợp lệ: tạo theo lịch lớp thứ 3 lúc 18:00.
    expect(res.body.startTime).toBe('18:00');
    expect(res.body.matchedBy).toBe('fallback');
  });

  it('nhiều buổi trong ngày, không khớp giờ → 2xx + needsReview, không mất dữ liệu', async () => {
    const classId = await createClass('Lớp 2 ca');
    for (const [s, e] of [
      ['2026-12-24T03:00:00.000Z', '2026-12-24T04:30:00.000Z'], // 10:00 VN
      ['2026-12-24T11:00:00.000Z', '2026-12-24T12:30:00.000Z'], // 18:00 VN
    ]) {
      const r = await http()
        .post('/sessions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId, startTime: s, endTime: e, type: 'regular' });
      expect(r.status).toBe(201);
    }

    const res = await timetable({
      classId,
      date: '2026-12-24',
      startTime: '15:00',
      records: records(),
    });
    expect(res.status).toBe(201);
    expect(res.body.matchedBy).toBe('ambiguous');
    expect(res.body.needsReview).toBe(true);
    expect(res.body.startTime).toBe('18:00'); // gần 15:00 nhất
    expect(res.body.attendanceRecords).toHaveLength(2);

    const flagged = await sessionModel.findById(res.body.sessionId).lean();
    expect(flagged?.needsReview).toBe(true);
    expect(flagged?.reviewReason).toContain('15:00');
  });

  it('không gửi giờ và chưa có buổi → tạo theo lịch lớp', async () => {
    const classId = await createClass('Lớp theo lịch');
    const res = await timetable({
      classId,
      date: '2026-12-29',
      records: records(),
    });
    expect(res.status).toBe(201);
    expect(res.body.startTime).toBe('18:00');
    expect(res.body.matchedBy).toBe('fallback');
    const s = await sessionModel.findById(res.body.sessionId).lean();
    expect(s?.room).toBe('P1');
  });

  describe('cron tự đánh vắng + đính chính', () => {
    let classId: string;
    let sessionId: string;

    beforeAll(async () => {
      classId = await createClass('Lớp cron');
      const now = Date.now();
      const session = await sessionModel.create({
        classId,
        startTime: new Date(now - 220 * 60 * 1000),
        endTime: new Date(now - 130 * 60 * 1000),
        status: 'approved',
        type: 'regular',
      });
      sessionId = session._id.toString();
    });

    it('2 lượt quét song song + 2 instance cron → mỗi học sinh 1 bản ghi, phụ huynh nhận đúng 1 thông báo', async () => {
      delete process.env.DISABLE_CRON;
      await Promise.all([
        attendanceService.runAttendanceScan(),
        attendanceService.runAttendanceScan(),
        attendanceService.handleScheduledAttendanceScan(),
        attendanceService.handleScheduledAttendanceScan(),
      ]).finally(() => {
        process.env.DISABLE_CRON = 'true';
      });

      const recs = await attendanceModel.find({ sessionId }).lean();
      expect(recs).toHaveLength(2);
      expect(
        recs.every((r) => r.status === 'absent' && r.source === 'auto'),
      ).toBe(true);

      const parentAlerts = await notificationModel.find({
        userId: parentId,
        dedupeKey: `attendance:absent:${sessionId}:${student1Id}`,
      });
      expect(parentAlerts).toHaveLength(1);
      expect(parentAlerts[0].studentId?.toString()).toBe(student1Id);
      // Chỉ đếm thông báo của buổi này: các test trên dùng ngày cố định (22-24/12/2026),
      // chạy sau giờ kết thúc của các buổi đó thì cron cũng quét và gửi thông báo cho chúng.
      const thisSession = { $regex: `^attendance:absent:${sessionId}:` };
      expect(
        await notificationModel.countDocuments({
          userId: student1Id,
          dedupeKey: thisSession,
        }),
      ).toBe(1);

      // Quét thêm lần nữa: không gửi lại (tổng thông báo của phụ huynh không đổi).
      const parentTotal = await notificationModel.countDocuments({
        userId: parentId,
      });
      await attendanceService.runAttendanceScan();
      expect(await notificationModel.countDocuments({ userId: parentId })).toBe(
        parentTotal,
      );
      expect(
        await notificationModel.countDocuments({
          userId: parentId,
          dedupeKey: thisSession,
        }),
      ).toBe(1);
    });

    it('sửa vắng → có mặt (gửi song song 2 lần) → phụ huynh nhận đúng 1 tin đính chính; điểm danh giáo viên ghi đè bản tự động', async () => {
      const mark = () =>
        http()
          .post('/attendance')
          .set('Authorization', `Bearer ${teacherToken}`)
          .send({ sessionId, studentId: student1Id, status: 'present' });
      const [a, b] = await Promise.all([mark(), mark()]);
      expect(a.status).toBe(201);
      expect(b.status).toBe(201);

      const rec = await attendanceModel
        .findOne({ sessionId, studentId: student1Id })
        .lean();
      expect(rec?.status).toBe('present');
      expect(rec?.source).toBe('manual');
      expect(await attendanceModel.countDocuments({ sessionId })).toBe(2);

      const corrections = await notificationModel.find({
        userId: parentId,
        dedupeKey: { $regex: /^attendance:correction:/ },
      });
      expect(corrections).toHaveLength(1);
      expect(corrections[0].body).toContain('có mặt');

      // Học sinh B không có phụ huynh, chưa được sửa: không có đính chính.
      expect(
        await notificationModel.countDocuments({
          userId: student2Id,
          dedupeKey: { $regex: /^attendance:correction:/ },
        }),
      ).toBe(0);
    });
  });

  it('ATTENDANCE_NOTIFY_ON_MARK=true: điểm danh vắng gửi song song → phụ huynh nhận đúng 1 cảnh báo', async () => {
    process.env.ATTENDANCE_NOTIFY_ON_MARK = 'true';
    try {
      const classId = await createClass('Lớp báo khi điểm danh');
      const body = {
        classId,
        date: '2027-01-05',
        startTime: '18:00',
        records: records('absent'),
      };
      const [a, b] = await Promise.all([timetable(body), timetable(body)]);
      expect(a.status).toBe(201);
      expect(b.status).toBe(201);

      const alerts = await notificationModel.find({
        userId: parentId,
        dedupeKey: `attendance:absent:${a.body.sessionId}:${student1Id}`,
      });
      expect(alerts).toHaveLength(1);
    } finally {
      delete process.env.ATTENDANCE_NOTIFY_ON_MARK;
    }
  });

  it('mặc định (cờ tắt): điểm danh vắng thủ công không gửi cảnh báo, tránh trùng với app mobile đang tự gửi', async () => {
    const classId = await createClass('Lớp cờ tắt');
    const res = await timetable({
      classId,
      date: '2027-01-12',
      startTime: '18:00',
      records: records('absent'),
    });
    expect(res.status).toBe(201);
    expect(
      await notificationModel.countDocuments({
        dedupeKey: `attendance:absent:${res.body.sessionId}:${student1Id}`,
      }),
    ).toBe(0);
  });
});
