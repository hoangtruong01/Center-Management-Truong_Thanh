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
import { EXPO_PUSH_URL, ExpoPushMessage, PushService } from '../src/push/push.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { FinanceService } from '../src/finance/finance.service';
import { ClassEntity, ClassDocument } from '../src/classes/schemas/class.schema';
import {
  Notification,
  NotificationDocument,
} from '../src/notifications/schemas/notification.schema';

/**
 * Push lên điện thoại: đăng ký / huỷ token (POST, DELETE /push/tokens) và gửi qua
 * Expo khi có thông báo mới. fetch được giả lập, không gọi mạng thật.
 */
describe('Push notifications (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let tokenModel: Model<PushTokenDocument>;
  let push: PushService;
  let notifications: NotificationsService;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  /** Mỗi lần gọi fetch: { url, headers, messages }. */
  let calls: { url: string; headers: Record<string, string>; messages: ExpoPushMessage[] }[];
  /** Vé Expo trả cho mỗi tin; mặc định ok. */
  let ticketFor: (m: ExpoPushMessage) => Record<string, unknown>;
  let fetchSpy: jest.SpyInstance;

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const T = (s: string) => `ExponentPushToken[${s}]`;
  const allMessages = () => calls.flatMap((c) => c.messages);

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
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    tokenModel = app.get<Model<PushTokenDocument>>(getModelToken(PushToken.name));
    push = app.get(PushService);
    notifications = app.get(NotificationsService);
    const users = app.get<Model<UserDocument>>(getModelToken(User.name));

    const passwordHash = await bcrypt.hash('Test123!', 10);
    for (const [key, role] of [
      ['admin', UserRole.Admin],
      ['teacher', UserRole.Teacher],
      ['student', UserRole.Student],
      ['parent', UserRole.Parent],
    ] as const) {
      const u = await users.create({
        name: key,
        email: `${key}@push.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
      });
      ids[key] = u._id.toString();
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@push.test`, password: 'Test123!' })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  beforeEach(async () => {
    await tokenModel.deleteMany({});
    calls = [];
    ticketFor = () => ({ status: 'ok', id: new Types.ObjectId().toString() });
    fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const messages = JSON.parse(String(init?.body)) as ExpoPushMessage[];
      calls.push({
        url: String(url),
        headers: init?.headers as Record<string, string>,
        messages,
      });
      return new Response(JSON.stringify({ data: messages.map((m) => ticketFor(m)) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    delete process.env.EXPO_ACCESS_TOKEN;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  const register = (who: string, token: string, platform = 'android', deviceId?: string) =>
    http()
      .post('/push/tokens')
      .set(as(who))
      .send({ token, platform, ...(deviceId ? { deviceId } : {}) });

  const notify = (body: Record<string, unknown>) =>
    http().post('/notifications').set(as('admin')).send({ title: 'Tiêu đề', body: 'Nội dung', ...body });

  describe('POST /push/tokens', () => {
    it('chưa đăng nhập => 401', async () => {
      await http().post('/push/tokens').send({ token: T('a'), platform: 'ios' }).expect(401);
      await http().delete('/push/tokens').send({ token: T('a') }).expect(401);
    });

    it('token sai định dạng hoặc nền tảng sai => 400 tiếng Việt', async () => {
      const bad = await register('student', 'abc').expect(400);
      expect(bad.body.message).toContain('Token thông báo không hợp lệ');
      const platform = await register('student', T('a'), 'web').expect(400);
      expect(platform.body.message).toContain('Nền tảng chỉ nhận ios hoặc android');
    });

    it('mọi vai trò đăng ký được; gọi lại không tạo trùng', async () => {
      for (const who of ['admin', 'teacher', 'student', 'parent']) {
        const res = await register(who, T(who), 'ios').expect(201);
        expect(res.body).toEqual({ ok: true });
      }
      await register('student', T('student'), 'ios').expect(201);
      expect(await tokenModel.countDocuments({ token: T('student') })).toBe(1);
      expect(await tokenModel.countDocuments()).toBe(4);
    });

    it('token đang thuộc người khác => chuyển sang người vừa đăng nhập', async () => {
      await register('student', T('shared'), 'android').expect(201);
      await register('parent', T('shared'), 'ios', 'device-1').expect(201);
      const doc = await tokenModel.findOne({ token: T('shared') }).lean();
      expect(doc?.userId.toString()).toBe(ids.parent);
      expect(doc?.platform).toBe('ios');
      expect(doc?.deviceId).toBe('device-1');
      expect(await tokenModel.countDocuments({ userId: new Types.ObjectId(ids.student) })).toBe(0);
    });

    it('cùng thiết bị cấp token mới => bỏ token cũ của thiết bị đó', async () => {
      await register('student', T('old'), 'android', 'phone-1').expect(201);
      await register('student', T('other'), 'android', 'phone-2').expect(201);
      await register('student', T('new'), 'android', 'phone-1').expect(201);
      const left = (await tokenModel.find({}).lean()).map((d) => d.token).sort();
      expect(left).toEqual([T('new'), T('other')]);
    });
  });

  describe('DELETE /push/tokens', () => {
    it('chỉ xoá được token của chính mình', async () => {
      await register('parent', T('p1')).expect(201);
      const other = await http().delete('/push/tokens').set(as('student')).send({ token: T('p1') }).expect(200);
      expect(other.body).toEqual({ ok: true });
      expect(await tokenModel.countDocuments({ token: T('p1') })).toBe(1);

      await http().delete('/push/tokens').set(as('parent')).send({ token: T('p1') }).expect(200);
      expect(await tokenModel.countDocuments({ token: T('p1') })).toBe(0);
    });

    it('thiếu token => 400', async () => {
      await http().delete('/push/tokens').set(as('parent')).send({}).expect(400);
    });
  });

  describe('gửi push khi có thông báo', () => {
    it('thông báo riêng: gửi tới mọi thiết bị của người nhận, data đúng hợp đồng', async () => {
      await register('student', T('s-ios'), 'ios').expect(201);
      await register('student', T('s-android'), 'android').expect(201);
      await register('teacher', T('t1')).expect(201);

      const res = await notify({ userId: ids.student, studentId: ids.student, type: 'info' }).expect(201);
      await push.idle();

      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe(EXPO_PUSH_URL);
      expect(calls[0].headers.Authorization).toBeUndefined();
      expect(calls[0].messages.map((m) => m.to).sort()).toEqual([T('s-android'), T('s-ios')]);
      expect(calls[0].messages[0]).toEqual({
        to: expect.any(String),
        title: 'Tiêu đề',
        body: 'Nội dung',
        sound: 'default',
        data: { notificationId: res.body._id, type: 'info', studentId: ids.student },
      });
    });

    it('người nhận chưa có token => không gọi Expo', async () => {
      await register('teacher', T('t1')).expect(201);
      await notify({ userId: ids.student }).expect(201);
      await push.idle();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('có EXPO_ACCESS_TOKEN => gửi kèm Authorization', async () => {
      process.env.EXPO_ACCESS_TOKEN = 'expo-test-token';
      await register('student', T('s1')).expect(201);
      await notify({ userId: ids.student }).expect(201);
      await push.idle();
      expect(calls[0].headers.Authorization).toBe('Bearer expo-test-token');
    });

    it('thông báo chung: gửi tới mọi token, mỗi lô tối đa 100', async () => {
      await tokenModel.insertMany(
        Array.from({ length: 230 }, (_, i) => ({
          token: T(`bulk${i}`),
          userId: new Types.ObjectId(),
          platform: i % 2 ? 'ios' : 'android',
        })),
      );
      await notify({ type: 'info' }).expect(201);
      await push.idle();

      expect(calls.map((c) => c.messages.length)).toEqual([100, 100, 30]);
      expect(new Set(allMessages().map((m) => m.to)).size).toBe(230);
    });

    it('Expo báo DeviceNotRegistered => xoá token đó, giữ token khác', async () => {
      await register('student', T('dead')).expect(201);
      await register('student', T('alive')).expect(201);
      ticketFor = (m) =>
        m.to === T('dead')
          ? { status: 'error', message: 'not registered', details: { error: 'DeviceNotRegistered' } }
          : { status: 'ok', id: 'x' };

      await notify({ userId: ids.student }).expect(201);
      await push.idle();
      const left = (await tokenModel.find({}).lean()).map((d) => d.token);
      expect(left).toEqual([T('alive')]);
    });

    it('Expo lỗi mạng hoặc HTTP 500 => thông báo vẫn tạo, token giữ nguyên', async () => {
      await register('student', T('s1')).expect(201);

      fetchSpy.mockImplementationOnce(async () => {
        throw new Error('network down');
      });
      const first = await notify({ userId: ids.student }).expect(201);
      expect(first.body._id).toBeDefined();
      await push.idle();

      fetchSpy.mockImplementationOnce(async () => new Response('oops', { status: 500 }));
      await notify({ userId: ids.student }).expect(201);
      await push.idle();

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(await tokenModel.countDocuments({ token: T('s1') })).toBe(1);
    });

    it('thông báo học phí: màn hình khoá chỉ hiện câu chung, có route; gửi đúng 1 lần', async () => {
      await register('parent', T('p1')).expect(201);
      const dto = {
        userId: ids.parent,
        title: 'Thanh toán thành công',
        body: 'Trung tâm đã nhận 1.500.000đ cho học phí Toán của học sinh An.',
        type: 'success',
        studentId: ids.student,
      };
      expect(await notifications.createOnce(dto, 'payment:success:abc')).toBe(true);
      expect(await notifications.createOnce(dto, 'payment:success:abc')).toBe(false);
      await push.idle();

      const messages = allMessages();
      expect(messages).toHaveLength(1);
      expect(messages[0].title).toBe('Thông báo học phí');
      expect(messages[0].body).not.toContain('1.500.000');
      expect(messages[0].data).toEqual({
        notificationId: expect.any(String),
        type: 'success',
        studentId: ids.student,
        route: '/(tabs)/payments',
      });
    });

    it('thông báo lương: push ẩn số tiền, trong app giữ nguyên; bấm trùng không báo lại', async () => {
      await register('teacher', T('t1')).expect(201);
      const finance = app.get(FinanceService);
      const notifModel = app.get<Model<NotificationDocument>>(getModelToken(Notification.name));
      const classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));
      const cls = await classes.create({
        name: 'Lớp lương',
        teacherId: new Types.ObjectId(ids.teacher),
        studentIds: [],
      });
      const classId = cls._id.toString();

      const payout = await finance.notifyTeacherPayout(ids.admin, ids.teacher, classId, 1, 2500000);
      await finance.notifyTeacherPayout(ids.admin, ids.teacher, classId, 1, 2500000);
      await push.idle();

      const messages = allMessages();
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({
        title: 'Thông báo lương',
        body: 'Có cập nhật về lương. Mở ứng dụng để xem chi tiết.',
        data: { route: '/payroll' },
      });
      const inApp = await notifModel
        .find({ userId: new Types.ObjectId(ids.teacher), dedupeKey: /^payout:/ })
        .lean();
      expect(inApp).toHaveLength(1);
      expect(inApp[0].body).toContain('2.500.000 VNĐ');
      expect(inApp[0].dedupeKey).toMatch(new RegExp(`^payout:${payout._id.toString()}:2500000:\\d+$`));

      // Admin sửa số tiền: báo lại
      await finance.notifyTeacherPayout(ids.admin, ids.teacher, classId, 1, 2600000);
      await push.idle();
      expect(allMessages()).toHaveLength(2);
    });

    it('báo admin (notifyAdmins): admin có token nhận push', async () => {
      await register('admin', T('a1')).expect(201);
      await notifications.notifyAdmins({ title: 'Có sự cố mới', body: 'Chi tiết', type: 'urgent' });
      await push.idle();
      expect(allMessages().map((m) => m.to)).toEqual([T('a1')]);
    });
  });
});
