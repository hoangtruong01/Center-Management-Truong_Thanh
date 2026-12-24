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
import {
  Notification,
  NotificationDocument,
} from '../src/notifications/schemas/notification.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { NotificationsService } from '../src/notifications/notifications.service';
import { AssignmentNotificationsService } from '../src/assignments/assignment-notifications.service';
import { ExpoPushMessage, PushService } from '../src/push/push.service';

/**
 * Thông báo bài tập: bài tập mới (HS trong lớp + PH), bài đã được chấm (HS + PH).
 * Có link "/assignments/<id>" để app mở đúng bài; push dùng link làm route.
 * Lớp: HS1, HS2. PH1 có 2 con HS1, HS2 (childrenIds). PH2 liên kết HS2 qua childEmail.
 * HS3 và PH3 ở ngoài lớp.
 */
describe('Thông báo bài tập (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let notifModel: Model<NotificationDocument>;
  let notificationsService: NotificationsService;
  let assignmentNotifications: AssignmentNotificationsService;
  let push: PushService;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  // 10:30 UTC = 17:30 giờ Việt Nam. Năm xa để hạn nộp luôn ở tương lai (POST chặn hạn quá khứ).
  const DUE = '2099-12-25T10:30:00.000Z';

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
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    notifModel = app.get<Model<NotificationDocument>>(getModelToken(Notification.name));
    notificationsService = app.get(NotificationsService);
    assignmentNotifications = app.get(AssignmentNotificationsService);
    push = app.get(PushService);
    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const mk = async (key: string, role: UserRole, extra: Record<string, unknown> = {}) => {
      const u = await users.create({
        name: key,
        email: `${key}@an.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
        ...extra,
      });
      ids[key] = u._id.toString();
    };
    await mk('teacher', UserRole.Teacher);
    await mk('student1', UserRole.Student);
    await mk('student2', UserRole.Student);
    await mk('student3', UserRole.Student);
    await mk('parent1', UserRole.Parent, { childrenIds: [ids.student1, ids.student2] });
    await mk('parent2', UserRole.Parent, { childEmail: 'STUDENT2@an.test' });
    await mk('parent3', UserRole.Parent, { childrenIds: [ids.student3] });
    const cls = await classes.create({
      name: 'Lớp thông báo',
      teacherId: new Types.ObjectId(ids.teacher),
      studentIds: [ids.student1, ids.student2].map((id) => new Types.ObjectId(id)),
    });
    ids.class = cls._id.toString();

    for (const key of ['teacher', 'student1', 'parent1']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@an.test`, password: 'Test123!' })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  const createAssignment = (title: string) =>
    http()
      .post('/assignments')
      .set(as('teacher'))
      .send({ title, classId: ids.class, type: 'assignment', dueDate: DUE, maxScore: 10 })
      .expect(201);

  const notifsOf = (who: string, filter: Record<string, unknown> = {}) =>
    notifModel.find({ userId: new Types.ObjectId(ids[who]), ...filter }).lean();

  describe('bài tập mới', () => {
    let assignmentId: string;

    beforeAll(async () => {
      const res = await createAssignment('Bài 1: Phân số');
      assignmentId = res.body._id;
    });

    it('HS trong lớp và PH của các em nhận; người ngoài lớp không nhận', async () => {
      const filter = { type: 'assignment' };
      expect(await notifsOf('student1', filter)).toHaveLength(1);
      expect(await notifsOf('student2', filter)).toHaveLength(1);
      // PH1 có 2 con trong lớp: 2 thông báo, mỗi cái gắn 1 con
      const p1 = await notifsOf('parent1', filter);
      expect(p1.map((n) => n.studentId?.toString()).sort()).toEqual(
        [ids.student1, ids.student2].sort(),
      );
      // PH2 liên kết bằng childEmail (khác hoa thường)
      const p2 = await notifsOf('parent2', filter);
      expect(p2.map((n) => n.studentId?.toString())).toEqual([ids.student2]);
      expect(await notifsOf('student3', filter)).toHaveLength(0);
      expect(await notifsOf('parent3', filter)).toHaveLength(0);
      expect(await notifsOf('teacher', filter)).toHaveLength(0);
    });

    it('nội dung, hạn theo giờ VN, link và dedupeKey đúng', async () => {
      const [n] = await notifsOf('student1', { type: 'assignment' });
      expect(n).toMatchObject({
        title: 'Bài tập mới',
        body: 'Bài tập mới: Bài 1: Phân số, hạn 25/12 17:30',
        link: `/assignments/${assignmentId}`,
        dedupeKey: `assignment:new:${assignmentId}:${ids.student1}`,
      });
      expect(n.studentId?.toString()).toBe(ids.student1);
    });

    it('GET /notifications trả link để app mở đúng bài', async () => {
      const res = await http().get('/notifications').set(as('parent1')).expect(200);
      const items = (res.body as { type?: string; link?: string }[]).filter(
        (n) => n.type === 'assignment',
      );
      expect(items).toHaveLength(2);
      expect(items.every((n) => n.link === `/assignments/${assignmentId}`)).toBe(true);
    });
  });

  it('push: route lấy từ link, có studentId', async () => {
    const sent: ExpoPushMessage[] = [];
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const batch = JSON.parse(String(init?.body)) as ExpoPushMessage[];
      sent.push(...batch);
      return new Response(JSON.stringify({ data: batch.map(() => ({ status: 'ok' })) }), {
        status: 200,
      });
    });
    try {
      await http()
        .post('/push/tokens')
        .set(as('student1'))
        .send({ token: 'ExponentPushToken[hs1]', platform: 'android' })
        .expect(201);
      const res = await createAssignment('Bài 2');
      await push.idle();

      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        to: 'ExponentPushToken[hs1]',
        title: 'Bài tập mới',
        data: {
          type: 'assignment',
          studentId: ids.student1,
          route: `/assignments/${res.body._id}`,
        },
      });
    } finally {
      fetchSpy.mockRestore();
      await http()
        .delete('/push/tokens')
        .set(as('student1'))
        .send({ token: 'ExponentPushToken[hs1]' })
        .expect(200);
    }
  });

  it('lỗi tạo thông báo không làm hỏng việc tạo bài tập', async () => {
    const spy = jest
      .spyOn(notificationsService, 'createOnce')
      .mockRejectedValue(new Error('db down'));
    try {
      const res = await createAssignment('Bài 3');
      expect(res.body.title).toBe('Bài 3');
    } finally {
      spy.mockRestore();
    }
  });

  describe('bài đã được chấm (notifyGraded)', () => {
    const assignmentId = new Types.ObjectId().toString();
    const submissionId = new Types.ObjectId().toString();
    const graded = (regradedAt?: Date) =>
      assignmentNotifications.notifyGraded({
        assignmentId,
        assignmentTitle: 'Bài kiểm tra 15 phút',
        submissionId,
        studentId: ids.student1,
        regradedAt,
      });

    it('lần chấm đầu: báo HS và PH của HS đó, không ghi điểm, gọi lại không trùng', async () => {
      expect(await graded()).toBe(2);
      expect(await graded()).toBe(0);

      const [hs] = await notifsOf('student1', { type: 'grade' });
      expect(hs).toMatchObject({
        title: 'Bài đã được chấm',
        body: 'Bài kiểm tra 15 phút đã được chấm',
        link: `/assignments/${assignmentId}`,
        dedupeKey: `grade:${submissionId}`,
      });
      const p1 = await notifsOf('parent1', { type: 'grade' });
      expect(p1.map((n) => n.studentId?.toString())).toEqual([ids.student1]);
      // PH2 chỉ liên kết HS2
      expect(await notifsOf('parent2', { type: 'grade' })).toHaveLength(0);
    });

    it('chấm lại: thông báo mới theo thời điểm chấm', async () => {
      const at = new Date('2026-12-26T02:00:00.000Z');
      expect(await graded(at)).toBe(2);
      expect(await graded(at)).toBe(0);
      const keys = (await notifsOf('student1', { type: 'grade' })).map((n) => n.dedupeKey).sort();
      expect(keys).toEqual([`grade:${submissionId}`, `grade:${submissionId}:${at.toISOString()}`]);
    });

    it('id học sinh sai => không gửi, không ném lỗi', async () => {
      expect(
        await assignmentNotifications.notifyGraded({
          assignmentId,
          assignmentTitle: 'X',
          submissionId,
          studentId: 'not-an-id',
        }),
      ).toBe(0);
    });
  });
});
