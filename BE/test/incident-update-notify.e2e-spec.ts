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
import { IncidentStatus, IncidentType } from '../src/incidents/schemas/incident.schema';
import {
  Notification,
  NotificationDocument,
} from '../src/notifications/schemas/notification.schema';

/**
 * Admin đổi trạng thái sự cố => BE tự báo người đã báo (không còn do web/mobile gọi
 * POST /notifications). Bản ghi trong app có ghi chú của admin; push trên màn hình
 * khoá chỉ hiện câu chung. Mỗi lần đổi trạng thái (hoặc đổi ghi chú khi không còn chờ
 * xử lý) là 1 thông báo; PATCH không đổi gì thì không báo.
 */
describe('Sự cố: BE tự báo người báo khi admin cập nhật (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let tokenModel: Model<PushTokenDocument>;
  let notifModel: Model<NotificationDocument>;
  let push: PushService;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let messages: ExpoPushMessage[];
  let fetchSpy: jest.SpyInstance;

  const NOTE = 'Đã gọi lại cho phụ huynh, SĐT 0901234567, hẹn 15h.';

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  const report = async (who = 'student') => {
    const res = await http()
      .post('/incidents')
      .set(as(who))
      .send({ type: IncidentType.BugError, description: 'Không mở được bài tập' })
      .expect(201);
    return res.body._id as string;
  };
  const patch = (id: string, body: Record<string, unknown>, who = 'admin') =>
    http().patch(`/incidents/${id}`).set(as(who)).send(body);
  const updates = (id: string) =>
    notifModel
      .find({ dedupeKey: new RegExp(`^incident-update:${id}:`) })
      .sort({ createdAt: 1, _id: 1 })
      .lean();
  /** Trạng thái trong khoá incident-update:<id>:<status>:<oid>. */
  const statusOf = (key?: string) => key?.split(':')[2];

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
    const users = app.get<Model<UserDocument>>(getModelToken(User.name));

    const passwordHash = await bcrypt.hash('Test123!', 10);
    for (const [key, role] of [
      ['admin', UserRole.Admin],
      ['teacher', UserRole.Teacher],
      ['student', UserRole.Student],
      ['student2', UserRole.Student],
      ['parent', UserRole.Parent],
    ] as const) {
      const u = await users.create({
        name: key,
        email: `${key}@inc-update.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
      });
      ids[key] = u._id.toString();
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@inc-update.test`, password: 'Test123!' })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
    await http()
      .post('/push/tokens')
      .set(as('student'))
      .send({ token: 'ExponentPushToken[student-inc]', platform: 'android' })
      .expect(201);
  });

  beforeEach(async () => {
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
    await tokenModel?.deleteMany({});
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('đã giải quyết: trong app có ghi chú, push chỉ câu chung không lộ ghi chú', async () => {
    const id = await report();
    await push.idle();
    messages = []; // bỏ qua push "sự cố mới" của admin (admin chưa có token) nếu có
    await patch(id, { status: IncidentStatus.Resolved, adminNote: NOTE }).expect(200);
    await push.idle();

    const rows = await updates(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: new Types.ObjectId(ids.student),
      title: '[Phản hồi sự cố] Đã giải quyết',
      body: `Phản hồi: ${NOTE}`,
      type: 'success',
    });
    expect(rows[0].dedupeKey).toMatch(new RegExp(`^incident-update:${id}:resolved:[0-9a-f]{24}$`));

    expect(messages).toHaveLength(1);
    expect(messages[0].title).toBe('Cập nhật sự cố');
    expect(messages[0].body).toBe('Sự cố bạn báo đã được cập nhật. Mở ứng dụng để xem chi tiết.');
    expect(JSON.stringify(messages[0])).not.toContain('0901234567');
    expect(JSON.stringify(messages[0])).not.toContain('Phản hồi:');
  });

  it('đang xử lý và từ chối: tiêu đề và loại đúng, mỗi trạng thái 1 thông báo', async () => {
    const id = await report();
    await patch(id, { status: IncidentStatus.InProgress, adminNote: 'Đang kiểm tra' }).expect(200);
    await patch(id, { status: IncidentStatus.Rejected, adminNote: 'Không tái hiện được' }).expect(200);

    const by = Object.fromEntries((await updates(id)).map((n) => [statusOf(n.dedupeKey), n]));
    expect(by.in_progress).toMatchObject({
      title: '[Phản hồi sự cố] Đang xử lý',
      body: 'Phản hồi: Đang kiểm tra',
      type: 'info',
    });
    expect(by.rejected).toMatchObject({
      title: '[Phản hồi sự cố] Từ chối',
      body: 'Phản hồi: Không tái hiện được',
      type: 'error',
    });
    expect(Object.keys(by)).toHaveLength(2);
  });

  it('PATCH y hệt (không đổi trạng thái, không đổi ghi chú) không báo lại', async () => {
    const id = await report();
    await patch(id, { status: IncidentStatus.Resolved, adminNote: 'Lần 1' }).expect(200);
    await patch(id, { status: IncidentStatus.Resolved, adminNote: 'Lần 1' }).expect(200);
    await patch(id, { status: IncidentStatus.Resolved }).expect(200);
    await patch(id, { adminNote: '  Lần 1  ' }).expect(200);
    const rows = await updates(id);
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toBe('Phản hồi: Lần 1');
  });

  it('đổi ghi chú khi đã giải quyết: báo lại với ghi chú mới', async () => {
    const id = await report();
    await patch(id, { status: IncidentStatus.Resolved, adminNote: 'Lần 1' }).expect(200);
    await patch(id, { status: IncidentStatus.Resolved, adminNote: 'Lần 2' }).expect(200);
    await patch(id, { adminNote: 'Lần 3' }).expect(200);
    const rows = await updates(id);
    expect(rows.map((r) => r.body)).toEqual(['Phản hồi: Lần 1', 'Phản hồi: Lần 2', 'Phản hồi: Lần 3']);
    expect(rows.every((r) => statusOf(r.dedupeKey) === 'resolved')).toBe(true);
  });

  it('mở lại: resolved → in_progress → resolved báo đủ 3 lần, lần cuối mang ghi chú mới', async () => {
    const id = await report();
    await patch(id, { status: IncidentStatus.Resolved, adminNote: 'Đã sửa' }).expect(200);
    await patch(id, { status: IncidentStatus.InProgress, adminNote: 'Lỗi tái diễn' }).expect(200);
    await patch(id, { status: IncidentStatus.Resolved, adminNote: 'Đã sửa hẳn' }).expect(200);
    const rows = await updates(id);
    expect(rows.map((r) => statusOf(r.dedupeKey))).toEqual(['resolved', 'in_progress', 'resolved']);
    expect(rows[2].body).toBe('Phản hồi: Đã sửa hẳn');
    expect(new Set(rows.map((r) => r.dedupeKey)).size).toBe(3);
  });

  it('mở lại sau từ chối: rejected → in_progress → rejected báo đủ 3 lần', async () => {
    const id = await report();
    await patch(id, { status: IncidentStatus.Rejected }).expect(200);
    await patch(id, { status: IncidentStatus.InProgress }).expect(200);
    await patch(id, { status: IncidentStatus.Rejected }).expect(200);
    expect((await updates(id)).map((r) => statusOf(r.dedupeKey))).toEqual([
      'rejected',
      'in_progress',
      'rejected',
    ]);
  });

  it('chỉ sửa ghi chú hoặc chuyển về chờ xử lý thì không báo; đổi trạng thái sau đó dùng ghi chú đã lưu', async () => {
    const id = await report();
    await patch(id, { adminNote: 'Chỉ ghi chú' }).expect(200);
    await patch(id, { status: IncidentStatus.Pending }).expect(200);
    expect(await updates(id)).toHaveLength(0);

    await patch(id, { status: IncidentStatus.Resolved }).expect(200);
    const rows = await updates(id);
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toBe('Phản hồi: Chỉ ghi chú');
  });

  it('chưa có ghi chú nào thì dùng câu mặc định theo trạng thái', async () => {
    const id = await report();
    await patch(id, { status: IncidentStatus.Resolved }).expect(200);
    const rows = await updates(id);
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toBe('Sự cố của bạn đã được giải quyết.');
  });

  it('chỉ người báo nhận; người khác không nhận gì', async () => {
    const id = await report('student');
    await patch(id, { status: IncidentStatus.Resolved, adminNote: NOTE }).expect(200);
    for (const who of ['student2', 'parent', 'teacher', 'admin']) {
      expect(
        await notifModel.countDocuments({ userId: ids[who], dedupeKey: /^incident-update:/ }),
      ).toBe(0);
    }
  });

  it('HS/PH/GV không gọi được PATCH /incidents/:id (403), không có thông báo nào', async () => {
    const id = await report();
    for (const who of ['student', 'student2', 'parent', 'teacher']) {
      await patch(id, { status: IncidentStatus.Resolved, adminNote: NOTE }, who).expect(403);
    }
    expect(await updates(id)).toHaveLength(0);
  });

  it('id sai định dạng hoặc không tồn tại: 404, không tạo thông báo', async () => {
    const before = await notifModel.countDocuments({ dedupeKey: /^incident-update:/ });
    await patch('abc', { status: IncidentStatus.Resolved }).expect(404);
    await patch(new Types.ObjectId().toString(), { status: IncidentStatus.Resolved }).expect(404);
    expect(await notifModel.countDocuments({ dedupeKey: /^incident-update:/ })).toBe(before);
  });

  it('pushTextFor: mọi khoá incident-update:* chỉ ra câu chung; khoá incident:<id> vẫn là "Sự cố mới"', () => {
    for (const status of ['in_progress', 'resolved', 'rejected']) {
      expect(
        pushTextFor({
          _id: 'x',
          title: '[Phản hồi sự cố] Đã giải quyết',
          body: `Phản hồi: ${NOTE}`,
          dedupeKey: `incident-update:${new Types.ObjectId()}:${status}`,
        }),
      ).toEqual({
        title: 'Cập nhật sự cố',
        body: 'Sự cố bạn báo đã được cập nhật. Mở ứng dụng để xem chi tiết.',
      });
    }
    expect(
      pushTextFor({ _id: 'x', title: 't', body: 'b', dedupeKey: `incident:${new Types.ObjectId()}` }).title,
    ).toBe('Sự cố mới');
  });

  it('app admin cũ còn gọi POST /notifications "[Phản hồi sự cố] …": 201 skipped, không tạo bản trùng / lộ ghi chú', async () => {
    const id = await report();
    await patch(id, { status: IncidentStatus.Resolved, adminNote: NOTE }).expect(200);
    const legacy = await http()
      .post('/notifications')
      .set(as('admin'))
      .send({
        userId: ids.student,
        title: '[Phản hồi sự cố] Đã giải quyết',
        body: `Phản hồi: ${NOTE}`,
        type: 'success',
      });
    expect(legacy.status).toBe(201);
    expect(legacy.body).toEqual({ skipped: true });
    expect(await updates(id)).toHaveLength(1);
    expect(
      await notifModel.countDocuments({
        userId: new Types.ObjectId(ids.student),
        title: '[Phản hồi sự cố] Đã giải quyết',
        dedupeKey: { $exists: false },
      }),
    ).toBe(0);
  });

  it('admin gửi tiêu đề khác qua POST /notifications vẫn tạo như cũ', async () => {
    const res = await http()
      .post('/notifications')
      .set(as('admin'))
      .send({ userId: ids.student, title: 'Nhắc lịch học', body: 'Mai học 18h' })
      .expect(201);
    expect(res.body._id).toBeDefined();
    expect(await notifModel.countDocuments({ title: 'Nhắc lịch học' })).toBe(1);
  });

  it('app cũ gọi notify-admin sau POST /incidents ("Sự cố mới: …" / "[Báo cáo sự cố] …"): count 0, admin chỉ có bản của BE', async () => {
    const id = await report();
    for (const title of ['Sự cố mới: Lỗi đăng nhập', '[Báo cáo sự cố] Lỗi giao diện']) {
      const res = await http()
        .post('/notifications/notify-admin')
        .set(as('parent'))
        .send({ title, body: 'Mô tả SĐT 0901234567' })
        .expect(201);
      expect(res.body.count).toBe(0);
    }
    expect(await notifModel.countDocuments({ dedupeKey: /^admin-report:/ })).toBe(0);
    expect(
      await notifModel.countDocuments({ userId: new Types.ObjectId(ids.admin), dedupeKey: `incident:${id}` }),
    ).toBe(1);

    const other = await http()
      .post('/notifications/notify-admin')
      .set(as('parent'))
      .send({ title: 'Cần hỗ trợ', body: 'x' })
      .expect(201);
    expect(other.body.count).toBe(1);
  });
});
