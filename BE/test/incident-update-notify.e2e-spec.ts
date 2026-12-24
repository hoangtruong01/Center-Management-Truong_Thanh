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
 * khoá chỉ hiện câu chung. Mỗi (sự cố, trạng thái) một thông báo.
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
    notifModel.find({ dedupeKey: new RegExp(`^incident-update:${id}:`) }).lean();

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
      dedupeKey: `incident-update:${id}:resolved`,
    });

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

    const by = Object.fromEntries((await updates(id)).map((n) => [n.dedupeKey, n]));
    expect(by[`incident-update:${id}:in_progress`]).toMatchObject({
      title: '[Phản hồi sự cố] Đang xử lý',
      body: 'Phản hồi: Đang kiểm tra',
      type: 'info',
    });
    expect(by[`incident-update:${id}:rejected`]).toMatchObject({
      title: '[Phản hồi sự cố] Từ chối',
      body: 'Phản hồi: Không tái hiện được',
      type: 'error',
    });
    expect(Object.keys(by)).toHaveLength(2);
  });

  it('PATCH lại cùng trạng thái không tạo thông báo trùng', async () => {
    const id = await report();
    await patch(id, { status: IncidentStatus.Resolved, adminNote: 'Lần 1' }).expect(200);
    await patch(id, { status: IncidentStatus.Resolved, adminNote: 'Lần 2' }).expect(200);
    const rows = await updates(id);
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toBe('Phản hồi: Lần 1');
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

  it('app mobile cũ còn gọi POST /notifications: vẫn chạy (trùng tạm thời), push không có khoá nên giữ chữ cũ', async () => {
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
    expect([200, 201]).toContain(legacy.status);
    // Bản của BE vẫn đúng 1; bản của app cũ là bản ghi riêng (không dedupeKey).
    expect(await updates(id)).toHaveLength(1);
  });
});
