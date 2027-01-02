/**
 * Thông báo khi GV điểm danh do BE gửi (web mới không tự gửi từ máy):
 * - POST /attendance?notify=1 và POST /attendance/timetable?notify=1: cảnh báo vắng/muộn
 *   cho HS và PH (PH theo childrenIds hoặc childEmail), mỗi buổi đúng 1 lần.
 * - Có mặt / có phép: không gửi. Sửa vắng → có mặt: gửi đính chính.
 * - Không có notify=1 (app cũ) và cờ ATTENDANCE_NOTIFY_ON_MARK tắt: không gửi.
 */
process.env.TZ = 'UTC';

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
  Notification,
  NotificationDocument,
} from '../src/notifications/schemas/notification.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

describe('Thông báo điểm danh do BE gửi (?notify=1) (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let classModel: Model<ClassDocument>;
  let sessionModel: Model<SessionDocument>;
  let notificationModel: Model<NotificationDocument>;
  let teacherToken: string;
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());

  let classSeq = 0;
  const createClass = async () => {
    const doc = await classModel.create({
      name: `Lớp báo ${++classSeq}`,
      teacherId: ids.teacher,
      studentIds: [ids.s1, ids.s2],
      enrollments: [ids.s1, ids.s2].map((studentId) => ({
        studentId,
        enrolledAt: new Date(Date.now() - 365 * 24 * 3600 * 1000),
        enrolledAtSource: 'exact',
      })),
      schedule: [{ dayOfWeek: 2, startTime: '18:00', endTime: '19:30', room: 'P1' }],
    });
    return doc._id.toString();
  };

  // Các thứ Ba (dayOfWeek 2), mỗi test 1 ngày để không đụng buổi của test khác.
  let tuesday = 0;
  const nextTuesday = () => {
    const d = new Date(Date.UTC(2027, 2, 2) + tuesday++ * 7 * 24 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  };

  const timetable = (query: string, body: Record<string, unknown>) =>
    http()
      .post(`/attendance/timetable${query}`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .send(body);

  const both = (status: string) => [
    { studentId: ids.s1, status },
    { studentId: ids.s2, status },
  ];

  const notesOfSession = (sessionId: string) =>
    notificationModel
      .find({ dedupeKey: new RegExp(`:${sessionId}:`) })
      .lean()
      .exec();
  const count = async (userId: string, dedupeKey: string) =>
    notificationModel.countDocuments({ userId: new Types.ObjectId(userId), dedupeKey });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.JWT_EXPIRES_IN = '15m';
    process.env.REFRESH_EXPIRES_IN = '7d';
    delete process.env.ATTENDANCE_NOTIFY_ON_MARK;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    classModel = app.get(getModelToken(ClassEntity.name));
    sessionModel = app.get(getModelToken(Session.name));
    notificationModel = app.get(getModelToken(Notification.name));
    await Promise.all([sessionModel.init(), notificationModel.init()]);

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const mk = async (key: string, role: UserRole, extra: Record<string, unknown> = {}) => {
      const u = await userModel.create({
        name: key,
        email: `${key}@notify.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
        ...extra,
      });
      ids[key] = u._id.toString();
    };
    await mk('teacher', UserRole.Teacher);
    await mk('s1', UserRole.Student);
    await mk('s2', UserRole.Student);
    // PH1 liên kết qua childrenIds; PH2 chỉ qua childEmail (khác hoa thường, thừa khoảng trắng).
    await mk('p1', UserRole.Parent, { childrenIds: [ids.s1] });
    await mk('p2', UserRole.Parent, { childEmail: ' S2@Notify.test ' });

    teacherToken = (
      await http()
        .post('/auth/login')
        .send({ email: 'teacher@notify.test', password: 'Test123!' })
        .expect(201)
    ).body.accessToken;
  }, 120000);

  afterAll(async () => {
    delete process.env.ATTENDANCE_NOTIFY_ON_MARK;
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('timetable ?notify=1, vắng: HS và PH (cả theo childEmail) nhận đúng 1 lần; gửi lại vẫn 1', async () => {
    const body = { classId: await createClass(), date: nextTuesday(), startTime: '18:00', records: both('absent') };
    const res = await timetable('?notify=1', body).expect(201);
    await timetable('?notify=1', body).expect(201);
    const sid = res.body.sessionId as string;

    expect(await count(ids.s1, `attendance:absent:${sid}:${ids.s1}`)).toBe(1);
    expect(await count(ids.p1, `attendance:absent:${sid}:${ids.s1}`)).toBe(1);
    expect(await count(ids.s2, `attendance:absent:${sid}:${ids.s2}`)).toBe(1);
    expect(await count(ids.p2, `attendance:absent:${sid}:${ids.s2}`)).toBe(1);
    expect(await notesOfSession(sid)).toHaveLength(4);
  });

  it('có mặt với ?notify=1: không gửi gì', async () => {
    const classId = await createClass();
    const res = await timetable('?notify=1', {
      classId,
      date: nextTuesday(),
      startTime: '18:00',
      records: [
        { studentId: ids.s1, status: 'present' },
        { studentId: ids.s2, status: 'present' },
      ],
    }).expect(201);
    expect(await notesOfSession(res.body.sessionId)).toHaveLength(0);
  });

  it.each([[''], ['?notify=0'], ['?notify=true'], ['?notify=abc']])(
    'cờ env tắt, query "%s": vắng không gửi cảnh báo (app cũ vẫn tự gửi)',
    async (query) => {
      const res = await timetable(query, {
        classId: await createClass(),
        date: nextTuesday(),
        startTime: '18:00',
        records: both('absent'),
      }).expect(201);
      expect(await notesOfSession(res.body.sessionId)).toHaveLength(0);
    },
  );

  it('sửa vắng → có mặt sau khi đã báo: HS và PH nhận đính chính', async () => {
    const body = { classId: await createClass(), date: nextTuesday(), startTime: '18:00' };
    const res = await timetable('?notify=1', { ...body, records: both('absent') }).expect(201);
    await timetable('?notify=1', { ...body, records: both('present') }).expect(201);
    const sid = res.body.sessionId as string;
    for (const [user, student] of [
      ['s1', 's1'],
      ['p1', 's1'],
      ['p2', 's2'],
    ]) {
      expect(
        await count(ids[user], `attendance:correction:present:${sid}:${ids[student]}`),
      ).toBe(1);
    }
  });

  it('POST /attendance?notify=1, đi muộn: PH nhận cảnh báo muộn; không notify thì không', async () => {
    const classId = await createClass();
    const mkSession = async (dayOffset: number) =>
      (
        await sessionModel.create({
          classId: new Types.ObjectId(classId),
          teacherId: new Types.ObjectId(ids.teacher),
          startTime: new Date(Date.now() - dayOffset * 24 * 3600 * 1000),
          endTime: new Date(Date.now() - dayOffset * 24 * 3600 * 1000 + 3600 * 1000),
          status: 'approved',
        })
      )._id.toString();
    const withNotify = await mkSession(1);
    const without = await mkSession(2);

    const mark = (query: string, sessionId: string) =>
      http()
        .post(`/attendance${query}`)
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({ sessionId, studentId: ids.s1, status: 'late' })
        .expect(201);
    await mark('?notify=1', withNotify);
    await mark('', without);

    expect(await count(ids.p1, `attendance:late:${withNotify}:${ids.s1}`)).toBe(1);
    expect(await count(ids.s1, `attendance:late:${withNotify}:${ids.s1}`)).toBe(1);
    expect(await notesOfSession(without)).toHaveLength(0);
  });
});
