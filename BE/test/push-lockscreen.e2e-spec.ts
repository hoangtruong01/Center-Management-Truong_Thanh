import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { PushToken, PushTokenDocument } from '../src/push/schemas/push-token.schema';
import { ExpoPushMessage, PushService, pushTextFor } from '../src/push/push.service';
import {
  NOTIFY_ADMIN_BODY_MAX,
  NOTIFY_ADMIN_LIMIT,
  NOTIFY_ADMIN_RATE_LIMITED,
  NotificationsService,
} from '../src/notifications/notifications.service';
import { AssignmentNotificationsService } from '../src/assignments/assignment-notifications.service';
import { IncidentType } from '../src/incidents/schemas/incident.schema';
import {
  Notification,
  NotificationDocument,
} from '../src/notifications/schemas/notification.schema';

/**
 * Chữ trên màn hình khoá: push chỉ hiện câu chung cho điểm danh, bài tập, chuyển lớp, sự cố,
 * notify-admin; lớp nghỉ / buổi, yêu cầu dời buổi không được duyệt bỏ lý do. Bản ghi trong app giữ nguyên.
 * Kèm: tạo sự cố => báo admin 1 lần; notify-admin cắt ngắn + giới hạn 5 lần/phút/người.
 */
describe('Push: chữ trên màn hình khoá (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let tokenModel: Model<PushTokenDocument>;
  let notifModel: Model<NotificationDocument>;
  let push: PushService;
  let notifications: NotificationsService;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let messages: ExpoPushMessage[];
  let fetchSpy: jest.SpyInstance;

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const T = (s: string) => `ExponentPushToken[${s}]`;
  const register = (who: string, token: string) =>
    http().post('/push/tokens').set(as(who)).send({ token, platform: 'android' }).expect(201);

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.JWT_EXPIRES_IN = '15m';
    process.env.REFRESH_EXPIRES_IN = '7d';
    delete process.env.EXPO_ACCESS_TOKEN;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    tokenModel = app.get<Model<PushTokenDocument>>(getModelToken(PushToken.name));
    notifModel = app.get<Model<NotificationDocument>>(getModelToken(Notification.name));
    push = app.get(PushService);
    notifications = app.get(NotificationsService);
    const users = app.get<Model<UserDocument>>(getModelToken(User.name));

    const passwordHash = await bcrypt.hash('Test123!', 10);
    for (const [key, role] of [
      ['admin', UserRole.Admin],
      ['admin2', UserRole.Admin],
      ['teacher', UserRole.Teacher],
      ['student', UserRole.Student],
      ['parent', UserRole.Parent],
    ] as const) {
      const u = await users.create({
        name: key,
        email: `${key}@lock.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
      });
      ids[key] = u._id.toString();
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@lock.test`, password: 'Test123!' })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  beforeEach(async () => {
    // Bài trước có thể còn thông báo đang gửi: chờ xong để không lọt sang bài này.
    await push.idle();
    await tokenModel.deleteMany({});
    await notifModel.deleteMany({});
    messages = [];
    fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const batch = JSON.parse(String(init?.body)) as ExpoPushMessage[];
      messages.push(...batch);
      return new Response(
        JSON.stringify({ data: batch.map(() => ({ status: 'ok', id: 'x' })) }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
  });

  afterEach(() => fetchSpy.mockRestore());

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  /** Tạo thông báo cho người nhận qua createOnce, chờ push gửi xong, trả tin push. */
  const sendOnce = async (
    who: string,
    dto: { title: string; body: string; type?: string },
    key: string,
  ) => {
    await register(who, T(`${who}${new Types.ObjectId()}`));
    expect(await notifications.createOnce({ userId: ids[who], ...dto }, key)).toBe(true);
    await push.idle();
    expect(messages).toHaveLength(1);
    return messages[0];
  };

  describe('điểm danh', () => {
    it.each([
      ['attendance:absent', 'Vắng học', 'Học sinh An vắng buổi Toán 18:00 ngày 20/12.'],
      ['attendance:late', 'Đi học muộn', 'Học sinh An đến muộn buổi Toán 18:00.'],
      ['attendance:correction:present', 'Sửa điểm danh', 'Điểm danh của An được sửa thành có mặt.'],
    ])('%s: push câu chung, trong app giữ nguyên', async (prefix, title, body) => {
      const key = `${prefix}:${new Types.ObjectId()}:${ids.student}`;
      const m = await sendOnce('parent', { title, body, type: 'warning' }, key);
      expect(m.title).toBe('Thông báo điểm danh');
      expect(m.body).toBe('Có cập nhật điểm danh. Mở ứng dụng để xem chi tiết.');
      expect(m.body).not.toContain('An');

      const inApp = await notifModel.findOne({ dedupeKey: key }).lean();
      expect(inApp?.title).toBe(title);
      expect(inApp?.body).toBe(body);
    });

    it('vắng nhiều (chronic) vẫn giữ câu riêng cho admin', () => {
      expect(
        pushTextFor({ _id: 'x', title: 'a', body: 'SĐT 0901', dedupeKey: 'attendance:chronic:1:2' }),
      ).toEqual({
        title: 'Cần liên hệ phụ huynh',
        body: 'Có học sinh nghỉ học nhiều buổi. Mở ứng dụng để xem chi tiết.',
      });
    });
  });

  describe('bài tập', () => {
    const title = 'Viết về ly hôn của ba mẹ';
    const assignmentId = new Types.ObjectId();
    const notify: Record<string, (classId: unknown) => Promise<number>> = {
      'Bài tập mới': (classId) =>
        app
          .get(AssignmentNotificationsService)
          .notifyNewAssignment({ _id: assignmentId, title, classId, dueDate: new Date() }),
      'Đổi hạn nộp bài': (classId) =>
        app
          .get(AssignmentNotificationsService)
          .notifyDueDateChanged({ _id: assignmentId, title, classId, dueDate: new Date() }),
      'Bài đã được chấm': () =>
        app.get(AssignmentNotificationsService).notifyGraded({
          assignmentId,
          assignmentTitle: title,
          submissionId: new Types.ObjectId(),
          studentId: ids.student,
          regradedAt: new Date(),
        }),
    };

    it.each(Object.keys(notify))(
      '%s: HS và PH thấy câu chung, trong app vẫn có tên bài',
      async (heading) => {
        const users = app.get<Model<UserDocument>>(getModelToken(User.name));
        await users.updateOne({ _id: ids.parent }, { childrenIds: [ids.student] });
        const cls = await app
          .get<Model<unknown>>(getModelToken('ClassEntity'))
          .create({ name: 'Văn 9', studentIds: [ids.student] });
        await register('student', T('hs'));
        await register('parent', T('ph'));

        expect(await notify[heading](cls._id)).toBe(2);
        await push.idle();

        expect(messages.map((m) => m.to).sort()).toEqual([T('hs'), T('ph')]);
        for (const m of messages) {
          expect(m.title).toBe(heading);
          expect(m.body).toBe('Có cập nhật về bài tập. Mở ứng dụng để xem chi tiết.');
          expect(JSON.stringify(m)).not.toContain(title);
          // Bấm vào vẫn mở đúng bài.
          expect(m.data.route).toBe(`/assignments/${assignmentId}`);
        }
        const inApp = await notifModel.find().lean();
        expect(inApp).toHaveLength(2);
        for (const n of inApp) {
          expect(n.title).toBe(heading);
          expect(n.body).toContain(title);
        }
      },
    );
  });

  it('chuyển lớp (type class_transfer, không có khoá): push câu chung', async () => {
    await register('student', T('s1'));
    await notifications.create({
      userId: ids.student,
      title: 'Đã chuyển lớp',
      body: 'Bạn được chuyển từ lớp Toán 6A sang lớp Toán 6B từ ngày 01/01.',
      type: 'class_transfer',
    });
    await push.idle();
    expect(messages).toHaveLength(1);
    expect(messages[0].title).toBe('Thông báo chuyển lớp');
    expect(messages[0].body).toBe('Có thay đổi về lớp học. Mở ứng dụng để xem chi tiết.');
    const inApp = await notifModel.findOne({ userId: ids.student }).lean();
    expect(inApp?.body).toContain('Toán 6B');
  });

  it('lớp nghỉ (session:cancelled:…): giữ tên lớp + giờ, bỏ lý do', async () => {
    const body = 'Lớp Toán 6A nghỉ buổi 18:00–19:30 ngày 24/12/2026. Lý do: GV ốm, gọi 0901234567';
    const key = `session:cancelled:${new Types.ObjectId()}:${ids.student}`;
    const m = await sendOnce('student', { title: 'Lớp nghỉ học', body, type: 'warning' }, key);
    expect(m.title).toBe('Lớp nghỉ học');
    expect(m.body).toBe('Lớp Toán 6A nghỉ buổi 18:00–19:30 ngày 24/12/2026.');
    expect(m.body).not.toMatch(/Lý do|0901234567/);
    expect(m.data.route).toBe('/(tabs)/schedule');

    const inApp = await notifModel.findOne({ dedupeKey: key }).lean();
    expect(inApp?.body).toBe(body);
  });

  it('lớp nghỉ không có lý do: giữ nguyên câu', () => {
    const body = 'Lớp Toán 6A nghỉ buổi 18:00–19:30 ngày 24/12/2026.';
    expect(
      pushTextFor({ _id: 'x', title: 'Lớp nghỉ học', body, dedupeKey: 'session:cancelled:1:2' }).body,
    ).toBe(body);
  });

  it('buổi không được duyệt (session:<id>:cancelled): bỏ lý do, mời mở app', async () => {
    const body = 'Buổi Toán 6A 18:00 24/12/2026 không được duyệt. Lý do: trùng lịch phòng 101';
    const key = `session:${new Types.ObjectId()}:cancelled`;
    const m = await sendOnce('teacher', { title: 'Buổi học không được duyệt', body }, key);
    expect(m.title).toBe('Buổi học không được duyệt');
    expect(m.body).toBe(
      'Buổi Toán 6A 18:00 24/12/2026 không được duyệt. Mở ứng dụng để xem lý do.',
    );
    const inApp = await notifModel.findOne({ dedupeKey: key }).lean();
    expect(inApp?.body).toBe(body);
  });

  it('yêu cầu dời buổi không được duyệt (session:<id>:move:…): bỏ lý do, mời mở app', async () => {
    const outcome = 'Buổi Toán 6A 18:00 ngày 24/12/2026 giữ nguyên giờ cũ.';
    const body = `${outcome} Lý do: Cô Lan nghỉ sinh, gọi 0901234567`;
    const key = `session:${new Types.ObjectId()}:move:2026-12-20T03:00:00.000Z:approved`;
    const m = await sendOnce('teacher', { title: 'Yêu cầu dời buổi không được duyệt', body }, key);
    expect(m.title).toBe('Yêu cầu dời buổi không được duyệt');
    expect(m.body).toBe(`${outcome} Mở ứng dụng để xem lý do.`);
    expect(JSON.stringify(m)).not.toMatch(/Cô Lan|0901234567/);
    const inApp = await notifModel.findOne({ dedupeKey: key }).lean();
    expect(inApp?.body).toBe(body);
  });

  it('yêu cầu dời buổi không kèm lý do, hoặc được duyệt: push giữ nguyên câu', () => {
    for (const body of [
      'Buổi Toán 6A 18:00 ngày 24/12/2026 giữ nguyên giờ cũ.',
      'Buổi Toán 6A 18:00 ngày 24/12/2026 được dời sang 19:00 ngày 26/12/2026.',
    ]) {
      expect(
        pushTextFor({ _id: 'x', title: 'Yêu cầu dời buổi', body, dedupeKey: 'session:abc:move:t:approved' }).body,
      ).toBe(body);
    }
  });

  it('buổi được duyệt: push giữ nguyên câu', () => {
    const body = 'Buổi Toán 6A 18:00 24/12/2026 đã được duyệt.';
    expect(
      pushTextFor({ _id: 'x', title: 'Buổi học đã được duyệt', body, dedupeKey: 'session:abc:approved' }),
    ).toEqual({ title: 'Buổi học đã được duyệt', body });
  });

  describe('sự cố mới', () => {
    it('học sinh tạo sự cố => mỗi admin nhận 1 thông báo câu chung, push không lộ mô tả', async () => {
      await register('admin', T('a1'));
      await register('admin2', T('a2'));
      await http()
        .post('/incidents')
        .set(as('student'))
        .send({ type: IncidentType.BugError, description: 'App lỗi, SĐT mẹ em 0901234567' })
        .expect(201);
      await push.idle();

      const inApp = await notifModel.find({ dedupeKey: /^incident:/ }).lean();
      expect(inApp.map((n) => n.userId?.toString()).sort()).toEqual([ids.admin, ids.admin2].sort());
      for (const n of inApp) {
        expect(n.title).toBe('Sự cố mới');
        expect(n.body).toBe('Có báo cáo sự cố mới. Mở ứng dụng để xem chi tiết.');
      }
      expect(messages).toHaveLength(2);
      for (const m of messages) {
        expect(m.title).toBe('Sự cố mới');
        expect(m.body).not.toContain('0901234567');
      }
      // Không gửi cho người báo
      expect(await notifModel.countDocuments({ userId: ids.student })).toBe(0);
    });

    it('cùng 1 sự cố báo lại => admin không nhận trùng', async () => {
      const key = `incident:${new Types.ObjectId()}`;
      const dto = { title: 'Sự cố mới', body: 'x', type: 'incident' };
      await notifications.notifyAdmins(dto, { dedupeKey: key });
      await notifications.notifyAdmins(dto, { dedupeKey: key });
      expect(await notifModel.countDocuments({ dedupeKey: key })).toBe(2); // 2 admin, mỗi người 1
    });
  });

  describe('POST /notifications/notify-admin (app cũ)', () => {
    it('push câu chung, trong app cắt ngắn, bỏ userId/studentId client gửi', async () => {
      await register('admin', T('a1'));
      const long = 'x'.repeat(2000);
      await http()
        .post('/notifications/notify-admin')
        .set(as('parent'))
        .send({ title: 'Báo sự cố', body: long, type: 'incident' })
        .expect(201);
      await push.idle();

      expect(messages).toHaveLength(1);
      expect(messages[0].title).toBe('Báo cáo mới');
      expect(messages[0].body).toBe('Có báo cáo mới gửi admin. Mở ứng dụng để xem chi tiết.');

      const inApp = await notifModel.find({ dedupeKey: /^admin-report:/ }).lean();
      expect(inApp).toHaveLength(2); // 2 admin
      for (const n of inApp) {
        expect(n.title).toBe('Báo sự cố');
        expect(n.body.length).toBe(NOTIFY_ADMIN_BODY_MAX);
        expect(n.dedupeKey).toContain(ids.parent);
      }
    });

    it('userId/studentId client gửi bị bỏ qua, không gửi nhầm cho học sinh', async () => {
      await http()
        .post('/notifications/notify-admin')
        .set(as('teacher'))
        .send({ title: 't', body: 'b', userId: ids.student, studentId: ids.student })
        .expect(201);
      expect(await notifModel.countDocuments({ userId: ids.student })).toBe(0);
      expect(await notifModel.countDocuments({ studentId: ids.student })).toBe(0);
    });

    it(`quá ${NOTIFY_ADMIN_LIMIT} lần/phút mỗi người => 429, người khác vẫn gửi được`, async () => {
      for (let i = 0; i < NOTIFY_ADMIN_LIMIT; i++) {
        await http()
          .post('/notifications/notify-admin')
          .set(as('student'))
          .send({ title: `t${i}`, body: 'b' })
          .expect(201);
      }
      const blocked = await http()
        .post('/notifications/notify-admin')
        .set(as('student'))
        .send({ title: 'spam', body: 'b' })
        .expect(429);
      expect(blocked.body.code).toBe(NOTIFY_ADMIN_RATE_LIMITED);
      expect(blocked.body.retryAfter).toBeGreaterThan(0);
      expect(await notifModel.countDocuments({ title: 'spam' })).toBe(0);

      await http()
        .post('/notifications/notify-admin')
        .set(as('parent'))
        .send({ title: 'ok', body: 'b' })
        .expect(201);
    });
  });
});
