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

const DAY = 24 * 3600 * 1000;
const HOUR = 3600 * 1000;

/**
 * BE-02 module sessions.
 * Lớp 1: GV A, HS 1, PH 1 (childrenIds). Lớp 2: GV B, HS 2, PH 2 (childEmail).
 * Chính sách (a): buổi do GV tạo hoặc dời giờ luôn chờ admin duyệt, không tạo/dời vào quá khứ.
 */
describe('Sessions access (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let sessions: Model<SessionDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const PASSWORD = 'Test123!';
  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const idsOf = (body: Array<{ _id: string }>) => body.map((s) => s._id).sort();
  const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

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
    sessions = app.get<Model<SessionDocument>>(getModelToken(Session.name));

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (key: string, role: UserRole, extra: Record<string, unknown> = {}) => ({
      name: key,
      email: `${key}@ses-test.com`,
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
    ]);
    for (const u of created) ids[u.name] = u._id.toString();
    const parents = await users.create([
      mk('parent1', UserRole.Parent, { childrenIds: [ids.student1] }),
      mk('parent2', UserRole.Parent, { childEmail: 'student2@ses-test.com' }),
    ]);
    for (const u of parents) ids[u.name] = u._id.toString();

    const [c1, c2] = await classes.create([
      {
        name: 'Lớp 1',
        teacherId: new Types.ObjectId(ids.teacherA),
        studentIds: [new Types.ObjectId(ids.student1)],
      },
      {
        name: 'Lớp 2',
        teacherId: new Types.ObjectId(ids.teacherB),
        studentIds: [new Types.ObjectId(ids.student2)],
      },
    ]);
    ids.class1 = c1._id.toString();
    ids.class2 = c2._id.toString();

    const [s1, s2] = await sessions.create([
      {
        classId: c1._id,
        startTime: new Date(Date.now() + 2 * DAY),
        endTime: new Date(Date.now() + 2 * DAY + HOUR),
        status: 'approved',
        createdBy: new Types.ObjectId(ids.admin),
      },
      {
        classId: c2._id,
        startTime: new Date(Date.now() + 3 * DAY),
        endTime: new Date(Date.now() + 3 * DAY + HOUR),
        status: 'approved',
        createdBy: new Types.ObjectId(ids.admin),
      },
    ]);
    ids.s1 = s1._id.toString();
    ids.s2 = s2._id.toString();

    for (const key of ['admin', 'teacherA', 'teacherB', 'student1', 'student2', 'parent1', 'parent2']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@ses-test.com`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('POST /sessions', () => {
    it('GV tạo buổi cho lớp mình: chờ duyệt, teacherId ép về chính GV', async () => {
      const res = await http()
        .post('/sessions')
        .set(as('teacherA'))
        .send({
          classId: ids.class1,
          teacherId: ids.teacherB,
          startTime: at(5 * DAY),
          endTime: at(5 * DAY + HOUR),
        })
        .expect(201);
      expect(res.body.status).toBe('pending');
      expect(res.body.teacherId).toBe(ids.teacherA);
      expect(res.body.createdBy).toBe(ids.teacherA);
    });

    it('GV không tạo buổi cho lớp không dạy (404)', async () => {
      await http()
        .post('/sessions')
        .set(as('teacherA'))
        .send({ classId: ids.class2, startTime: at(6 * DAY), endTime: at(6 * DAY + HOUR) })
        .expect(404);
    });

    it('GV tạo buổi không chọn lớp => 400 SESSION_CLASS_REQUIRED', async () => {
      const res = await http()
        .post('/sessions')
        .set(as('teacherA'))
        .send({ startTime: at(6 * DAY), endTime: at(6 * DAY + HOUR) })
        .expect(400);
      expect(res.body.code).toBe('SESSION_CLASS_REQUIRED');
    });

    it('GV tạo buổi trong quá khứ => 400 SESSION_IN_PAST', async () => {
      const res = await http()
        .post('/sessions')
        .set(as('teacherA'))
        .send({ classId: ids.class1, startTime: at(-DAY), endTime: at(-DAY + HOUR) })
        .expect(400);
      expect(res.body.code).toBe('SESSION_IN_PAST');
    });

    it('giờ kết thúc không sau giờ bắt đầu => 400 SESSION_INVALID_RANGE', async () => {
      // Một mốc duy nhất: gọi at() hai lần có thể lệch 1 ms khi máy nặng, endTime thành sau startTime.
      const t = at(7 * DAY);
      const res = await http()
        .post('/sessions')
        .set(as('admin'))
        .send({ classId: ids.class1, startTime: t, endTime: t })
        .expect(400);
      expect(res.body.code).toBe('SESSION_INVALID_RANGE');
    });

    it('admin vẫn tạo được buổi trong quá khứ (nhập bù)', async () => {
      await http()
        .post('/sessions')
        .set(as('admin'))
        .send({ classId: ids.class1, startTime: at(-2 * DAY), endTime: at(-2 * DAY + HOUR) })
        .expect(201);
    });

    it('HS/PH không tạo buổi (403)', async () => {
      await http()
        .post('/sessions')
        .set(as('student1'))
        .send({ classId: ids.class1, startTime: at(8 * DAY), endTime: at(8 * DAY + HOUR) })
        .expect(403);
    });
  });

  describe('POST /sessions/bulk', () => {
    it('GV không tạo hàng loạt cho lớp không dạy (404)', async () => {
      await http()
        .post('/sessions/bulk')
        .set(as('teacherA'))
        .send({
          classId: ids.class2,
          sessions: [{ startTime: at(9 * DAY), endTime: at(9 * DAY + HOUR) }],
        })
        .expect(404);
    });

    it('có 1 buổi trong quá khứ thì không tạo buổi nào', async () => {
      const before = await sessions.countDocuments({ classId: new Types.ObjectId(ids.class1) });
      const res = await http()
        .post('/sessions/bulk')
        .set(as('teacherA'))
        .send({
          classId: ids.class1,
          sessions: [
            { startTime: at(10 * DAY), endTime: at(10 * DAY + HOUR) },
            { startTime: at(-DAY), endTime: at(-DAY + HOUR) },
          ],
        })
        .expect(400);
      expect(res.body.code).toBe('SESSION_IN_PAST');
      const after = await sessions.countDocuments({ classId: new Types.ObjectId(ids.class1) });
      expect(after).toBe(before);
    });

    it('phần tử sai định dạng => 400', async () => {
      await http()
        .post('/sessions/bulk')
        .set(as('admin'))
        .send({ classId: ids.class1, sessions: [{ startTime: 'x', endTime: 'y' }] })
        .expect(400);
    });
  });

  describe('PATCH /sessions/:id', () => {
    it('GV không đổi trạng thái hay lớp => 403 SESSION_FIELD_ADMIN_ONLY', async () => {
      const r1 = await http()
        .patch(`/sessions/${ids.s1}`)
        .set(as('teacherA'))
        .send({ status: 'cancelled' })
        .expect(403);
      expect(r1.body.code).toBe('SESSION_FIELD_ADMIN_ONLY');
      expect(r1.body.fields).toEqual(['status']);
      const r2 = await http()
        .patch(`/sessions/${ids.s1}`)
        .set(as('teacherA'))
        .send({ classId: ids.class2 })
        .expect(403);
      expect(r2.body.code).toBe('SESSION_FIELD_ADMIN_ONLY');
    });

    it('GV lớp khác không sửa được (404)', async () => {
      await http().patch(`/sessions/${ids.s1}`).set(as('teacherB')).send({ note: 'x' }).expect(404);
    });

    it('GV dời buổi vào quá khứ => 400 SESSION_IN_PAST', async () => {
      const res = await http()
        .patch(`/sessions/${ids.s1}`)
        .set(as('teacherA'))
        .send({ startTime: at(-DAY), endTime: at(-DAY + HOUR) })
        .expect(400);
      expect(res.body.code).toBe('SESSION_IN_PAST');
    });

    it('GV sửa ghi chú: giữ trạng thái đã duyệt', async () => {
      const res = await http()
        .patch(`/sessions/${ids.s1}`)
        .set(as('teacherA'))
        .send({ note: 'Mang máy tính' })
        .expect(200);
      expect(res.body.status).toBe('approved');
    });

    it('GV dời giờ buổi đã duyệt: buổi quay về chờ duyệt', async () => {
      const res = await http()
        .patch(`/sessions/${ids.s1}`)
        .set(as('teacherA'))
        .send({ startTime: at(4 * DAY), endTime: at(4 * DAY + HOUR) })
        .expect(200);
      expect(res.body.status).toBe('pending');
      expect(res.body.approvedBy ?? null).toBeNull();
    });

    it('admin duyệt lại: ghi approvedBy', async () => {
      const res = await http()
        .patch(`/sessions/${ids.s1}`)
        .set(as('admin'))
        .send({ status: 'approved' })
        .expect(200);
      expect(res.body.status).toBe('approved');
      expect(res.body.approvedBy).toBe(ids.admin);
    });

    it('id sai định dạng => 404', async () => {
      await http().patch('/sessions/abc').set(as('admin')).send({ note: 'x' }).expect(404);
    });
  });

  describe('Duyệt / không duyệt buổi chờ: thông báo cho GV', () => {
    let notifications: Model<NotificationDocument>;
    let nextDay = 20;
    const createdIds: string[] = [];
    // Dọn để các test "Đọc lịch" phía sau không thấy buổi tạo thêm ở đây.
    afterAll(async () => {
      await sessions.deleteMany({ _id: { $in: createdIds.map((id) => new Types.ObjectId(id)) } });
    });
    const pending = async (teacherId?: string) => {
      // Mỗi buổi một ngày để không đụng unique index lớp + ngày + giờ.
      const offset = nextDay++ * DAY;
      const s = await sessions.create({
        classId: new Types.ObjectId(ids.class1),
        teacherId: teacherId ? new Types.ObjectId(teacherId) : undefined,
        startTime: new Date(Date.now() + offset),
        endTime: new Date(Date.now() + offset + HOUR),
        status: 'pending',
        createdBy: new Types.ObjectId(ids.teacherA),
      });
      createdIds.push(s._id.toString());
      return s._id.toString();
    };
    const notesFor = (userId: string, sessionId: string) =>
      notifications
        .find({ userId: new Types.ObjectId(userId), dedupeKey: new RegExp(`^session:${sessionId}:`) })
        .lean()
        .exec();

    beforeAll(() => {
      notifications = app.get<Model<NotificationDocument>>(getModelToken(Notification.name));
    });

    it('admin duyệt: GV của lớp nhận 1 thông báo, gọi lại không gửi trùng', async () => {
      const id = await pending();
      await http().patch(`/sessions/${id}`).set(as('admin')).send({ status: 'approved' }).expect(200);
      const notes = await notesFor(ids.teacherA, id);
      expect(notes).toHaveLength(1);
      expect(notes[0].body).toMatch(/^Buổi Lớp 1 \d{2}:\d{2} \d{2}\/\d{2}\/\d{4} đã được duyệt\.$/);
      expect(notes[0].dedupeKey).toBe(`session:${id}:approved`);

      // Đã duyệt rồi thì PATCH status lần nữa không phải chuyển từ "chờ duyệt": không gửi thêm.
      await http().patch(`/sessions/${id}`).set(as('admin')).send({ status: 'approved' }).expect(200);
      expect(await notesFor(ids.teacherA, id)).toHaveLength(1);
    });

    it('admin không duyệt kèm lý do: lưu lý do, báo GV dạy thay (teacherId của buổi)', async () => {
      const id = await pending(ids.teacherB);
      const res = await http()
        .patch(`/sessions/${id}`)
        .set(as('admin'))
        .send({ status: 'cancelled', cancelReason: '  Trùng lịch phòng  ' })
        .expect(200);
      expect(res.body.status).toBe('cancelled');
      expect(res.body.cancelReason).toBe('Trùng lịch phòng');
      expect(res.body.cancelledBy).toBe(ids.admin);
      expect(await notesFor(ids.teacherA, id)).toHaveLength(0);
      const notes = await notesFor(ids.teacherB, id);
      expect(notes).toHaveLength(1);
      expect(notes[0].body).toMatch(/không được duyệt\. Lý do: Trùng lịch phòng$/);
      expect(notes[0].dedupeKey).toBe(`session:${id}:cancelled`);
    });

    it('không duyệt không kèm lý do: thông báo không có phần lý do', async () => {
      const id = await pending();
      await http().patch(`/sessions/${id}`).set(as('admin')).send({ status: 'cancelled' }).expect(200);
      const notes = await notesFor(ids.teacherA, id);
      expect(notes).toHaveLength(1);
      expect(notes[0].body).toMatch(/không được duyệt\.$/);
    });

    it('cancelReason không đi kèm status "cancelled" => 400 SESSION_REASON_WITHOUT_CANCEL', async () => {
      const id = await pending();
      const res = await http()
        .patch(`/sessions/${id}`)
        .set(as('admin'))
        .send({ status: 'approved', cancelReason: 'x' })
        .expect(400);
      expect(res.body.code).toBe('SESSION_REASON_WITHOUT_CANCEL');
    });

    it('GV gửi cancelReason => 403 SESSION_FIELD_ADMIN_ONLY', async () => {
      const id = await pending();
      const res = await http()
        .patch(`/sessions/${id}`)
        .set(as('teacherA'))
        .send({ cancelReason: 'x' })
        .expect(403);
      expect(res.body.fields).toEqual(['cancelReason']);
    });

    it('cancelReason quá 500 ký tự => 400', async () => {
      const id = await pending();
      await http()
        .patch(`/sessions/${id}`)
        .set(as('admin'))
        .send({ status: 'cancelled', cancelReason: 'a'.repeat(501) })
        .expect(400);
    });
  });

  describe('Trạng thái ban đầu: admin tạo thì đã duyệt, GV tạo thì chờ duyệt', () => {
    const createdIds: string[] = [];
    let class3: string;
    let nextDay = 40;
    const slot = () => {
      const offset = nextDay++ * DAY;
      return { startTime: at(offset), endTime: at(offset + HOUR) };
    };
    const expectApprovedByAdmin = (body: Record<string, unknown>) => {
      expect(body.status).toBe('approved');
      expect(body.approvedBy).toBe(ids.admin);
      expect(typeof body.approvedAt).toBe('string');
    };

    beforeAll(async () => {
      const classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));
      // Lớp riêng, không GV, không HS, lịch học mọi ngày trong tuần (cho generate).
      const c3 = await classes.create({
        name: 'Lớp 3',
        studentIds: [],
        schedule: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
          dayOfWeek,
          startTime: '18:00',
          endTime: '19:30',
        })),
      });
      class3 = c3._id.toString();
    });

    // Dọn để các test "Đọc lịch" phía sau không thấy buổi tạo thêm ở đây.
    afterAll(async () => {
      await sessions.deleteMany({
        $or: [
          { _id: { $in: createdIds.map((id) => new Types.ObjectId(id)) } },
          { classId: new Types.ObjectId(class3) },
        ],
      });
    });

    it('POST /sessions: admin tạo => approved, có approvedBy/approvedAt, không gửi thông báo duyệt', async () => {
      const res = await http()
        .post('/sessions')
        .set(as('admin'))
        .send({ classId: ids.class1, ...slot() })
        .expect(201);
      createdIds.push(res.body._id);
      expectApprovedByAdmin(res.body);

      const notifications = app.get<Model<NotificationDocument>>(getModelToken(Notification.name));
      const count = await notifications.countDocuments({
        dedupeKey: new RegExp(`^session:${res.body._id}:`),
      });
      expect(count).toBe(0);
    });

    it('POST /sessions: GV tạo => pending, chưa có approvedBy/approvedAt', async () => {
      const res = await http()
        .post('/sessions')
        .set(as('teacherA'))
        .send({ classId: ids.class1, ...slot() })
        .expect(201);
      createdIds.push(res.body._id);
      expect(res.body.status).toBe('pending');
      expect(res.body.approvedBy ?? null).toBeNull();
      expect(res.body.approvedAt ?? null).toBeNull();
    });

    it('POST /sessions/bulk: admin => mọi buổi approved; GV => mọi buổi pending', async () => {
      const admin = await http()
        .post('/sessions/bulk')
        .set(as('admin'))
        .send({ classId: ids.class1, sessions: [slot(), slot()] })
        .expect(201);
      createdIds.push(...admin.body.map((s: { _id: string }) => s._id));
      expect(admin.body).toHaveLength(2);
      admin.body.forEach(expectApprovedByAdmin);

      const teacher = await http()
        .post('/sessions/bulk')
        .set(as('teacherA'))
        .send({ classId: ids.class1, sessions: [slot()] })
        .expect(201);
      createdIds.push(...teacher.body.map((s: { _id: string }) => s._id));
      expect(teacher.body[0].status).toBe('pending');
    });

    it('POST /sessions/generate: buổi sinh từ thời khoá biểu => approved', async () => {
      const start = new Date(Date.now() + 60 * DAY);
      const res = await http()
        .post('/sessions/generate')
        .set(as('admin'))
        .send({
          classId: class3,
          startDate: start.toISOString(),
          endDate: new Date(start.getTime() + 2 * DAY).toISOString(),
        })
        .expect(201);
      expect(res.body.sessions.length).toBeGreaterThanOrEqual(2);
      res.body.sessions.forEach(expectApprovedByAdmin);
    });

    it('cancel-and-makeup không xung đột => buổi bù approved; buổi gốc bị huỷ', async () => {
      const original = await http()
        .post('/sessions')
        .set(as('admin'))
        .send({ classId: ids.class1, ...slot() })
        .expect(201);
      createdIds.push(original.body._id);

      const makeup = slot();
      const res = await http()
        .post(`/sessions/${original.body._id}/cancel-and-makeup`)
        .set(as('admin'))
        .send({
          reason: 'GV ốm',
          makeupStartTime: makeup.startTime,
          makeupEndTime: makeup.endTime,
        })
        .expect(201);
      createdIds.push(res.body.makeupSessionId);
      expect(res.body.report.policyDecision.requiresManualResolution).toBe(false);
      expectApprovedByAdmin(res.body.makeupSession);

      const cancelled = await sessions.findById(original.body._id).lean().exec();
      expect(cancelled?.status).toBe('cancelled');
    });
  });

  describe('teacherId / classId rỗng "" coi như không gửi', () => {
    const createdIds: string[] = [];
    let nextDay = 70;
    const slot = () => {
      const offset = nextDay++ * DAY;
      return { startTime: at(offset), endTime: at(offset + HOUR) };
    };
    const fresh = async () => {
      const res = await http()
        .post('/sessions')
        .set(as('admin'))
        .send({ classId: ids.class1, teacherId: ids.teacherA, ...slot() })
        .expect(201);
      createdIds.push(res.body._id);
      return res.body._id as string;
    };

    afterAll(async () => {
      await sessions.deleteMany({ _id: { $in: createdIds.map((id) => new Types.ObjectId(id)) } });
    });

    it('POST admin teacherId "" => 201, buổi không có teacherId', async () => {
      const res = await http()
        .post('/sessions')
        .set(as('admin'))
        .send({ classId: ids.class1, teacherId: '', ...slot() })
        .expect(201);
      createdIds.push(res.body._id);
      expect(res.body.teacherId ?? null).toBeNull();
    });

    it('PATCH admin teacherId "" / classId "" => 200, giữ nguyên GV và lớp', async () => {
      const id = await fresh();
      const res = await http()
        .patch(`/sessions/${id}`)
        .set(as('admin'))
        .send({ teacherId: '', classId: '', note: 'x' })
        .expect(200);
      expect(res.body.teacherId).toBe(ids.teacherA);
      expect(res.body.classId).toBe(ids.class1);
      expect(res.body.note).toBe('x');
    });

    it('PATCH GV gửi teacherId "" => 200, không bị coi là đổi trường chỉ admin', async () => {
      const id = await fresh();
      const res = await http()
        .patch(`/sessions/${id}`)
        .set(as('teacherA'))
        .send({ teacherId: '', note: 'y' })
        .expect(200);
      expect(res.body.note).toBe('y');
      expect(res.body.teacherId).toBe(ids.teacherA);
    });

    it('teacherId sai định dạng vẫn 400', async () => {
      await http()
        .post('/sessions')
        .set(as('admin'))
        .send({ classId: ids.class1, teacherId: 'abc', ...slot() })
        .expect(400);
      const id = await fresh();
      await http().patch(`/sessions/${id}`).set(as('admin')).send({ teacherId: 'abc' }).expect(400);
    });
  });

  describe('POST /sessions/check-conflict', () => {
    it('GV chỉ kiểm được lịch của chính mình', async () => {
      // Buổi s2 của GV B trùng giờ này; GV A truyền teacherId = GV B vẫn chỉ nhận lịch của GV A
      const res = await http()
        .post('/sessions/check-conflict')
        .set(as('teacherA'))
        .send({ teacherId: ids.teacherB, startTime: at(3 * DAY), endTime: at(3 * DAY + HOUR) })
        .expect(201);
      expect(res.body.hasConflict).toBe(false);
    });

    it('admin kiểm được lịch của GV bất kỳ', async () => {
      const res = await http()
        .post('/sessions/check-conflict')
        .set(as('admin'))
        .send({ teacherId: ids.teacherB, startTime: at(3 * DAY), endTime: at(3 * DAY + HOUR) })
        .expect(201);
      expect(res.body.hasConflict).toBe(true);
    });
  });

  describe('Đọc lịch', () => {
    const classOf = (s: { classId: string | { _id: string } }) =>
      typeof s.classId === 'object' ? s.classId._id : s.classId;

    it.each([
      ['student1', 'class1'],
      ['parent1', 'class1'],
      ['teacherA', 'class1'],
      ['student2', 'class2'],
      ['parent2', 'class2'],
      ['teacherB', 'class2'],
    ])('GET /sessions không tham số: %s chỉ thấy buổi của %s', async (who, cls) => {
      const res = await http().get('/sessions').set(as(who)).expect(200);
      expect(res.body.length).toBeGreaterThan(0);
      for (const s of res.body) expect(classOf(s)).toBe(ids[cls]);
    });

    it('GET /sessions: admin thấy cả 2 lớp', async () => {
      const res = await http().get('/sessions').set(as('admin')).expect(200);
      const classIds = new Set(res.body.map(classOf));
      expect(classIds).toEqual(new Set([ids.class1, ids.class2]));
    });

    it.each([
      ['parent1', 'student1', 200],
      ['teacherA', 'student1', 200],
      ['parent2', 'student1', 404],
      ['teacherB', 'student1', 404],
      ['student2', 'student1', 404],
    ])('GET /sessions?studentId: %s xem %s => %s', async (who, student, code) => {
      await http().get(`/sessions?studentId=${ids[student]}`).set(as(who)).expect(code);
    });

    it.each([
      ['student1', 200],
      ['student2', 404],
      ['teacherB', 404],
    ])('GET /sessions?classId=lớp 1: %s => %s', async (who, code) => {
      await http().get(`/sessions?classId=${ids.class1}`).set(as(who)).expect(code);
    });

    it.each(['admin', 'teacherA', 'student1', 'parent1'])('GET /sessions/:id cho thành viên lớp (%s)', async (who) => {
      const res = await http().get(`/sessions/${ids.s1}`).set(as(who)).expect(200);
      expect(res.body._id).toBe(ids.s1);
    });

    it.each(['teacherB', 'student2', 'parent2'])('GET /sessions/:id chặn người ngoài lớp (%s)', async (who) => {
      await http().get(`/sessions/${ids.s1}`).set(as(who)).expect(404);
    });

    it('GET /sessions/:id cho HS: không có danh sách học sinh, không có email', async () => {
      const res = await http().get(`/sessions/${ids.s1}`).set(as('student1')).expect(200);
      expect(res.body.classId.studentIds).toBeUndefined();
      expect(res.body.createdBy).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain('@ses-test.com');
    });

    it('GET /sessions/schedule: GV truyền teacherId người khác vẫn chỉ thấy lịch của mình', async () => {
      const res = await http()
        .get('/sessions/schedule')
        .query({ startDate: at(-7 * DAY), endDate: at(30 * DAY), teacherId: ids.teacherA })
        .set(as('teacherB'))
        .expect(200);
      expect(res.body.length).toBeGreaterThan(0);
      for (const s of res.body) expect(classOf(s)).toBe(ids.class2);
    });

    it('GET /sessions/schedule: HS lọc lớp khác => rỗng; PH chỉ thấy lớp của con', async () => {
      const s = await http()
        .get('/sessions/schedule')
        .query({ startDate: at(-7 * DAY), endDate: at(30 * DAY), classId: ids.class2 })
        .set(as('student1'))
        .expect(200);
      expect(s.body).toEqual([]);
      const p = await http()
        .get('/sessions/schedule')
        .query({ startDate: at(-7 * DAY), endDate: at(30 * DAY) })
        .set(as('parent1'))
        .expect(200);
      expect(p.body.length).toBeGreaterThan(0);
      for (const item of p.body) expect(classOf(item)).toBe(ids.class1);
      expect(JSON.stringify(p.body)).not.toContain('@ses-test.com');
    });

    it('GET /sessions/teacher/:id: chỉ admin hoặc chính GV', async () => {
      const q = { startDate: at(-7 * DAY), endDate: at(30 * DAY) };
      await http().get(`/sessions/teacher/${ids.teacherA}`).query(q).set(as('teacherA')).expect(200);
      await http().get(`/sessions/teacher/${ids.teacherA}`).query(q).set(as('admin')).expect(200);
      await http().get(`/sessions/teacher/${ids.teacherA}`).query(q).set(as('teacherB')).expect(404);
      await http().get(`/sessions/teacher/${ids.teacherA}`).query(q).set(as('student1')).expect(403);
    });

    it('GET /sessions/student/:id: chỉ người xem được học sinh', async () => {
      const q = { startDate: at(-7 * DAY), endDate: at(30 * DAY) };
      const ok = await http().get(`/sessions/student/${ids.student1}`).query(q).set(as('parent1')).expect(200);
      expect(idsOf(ok.body)).toContain(ids.s1);
      await http().get(`/sessions/student/${ids.student1}`).query(q).set(as('parent2')).expect(404);
      await http().get(`/sessions/student/${ids.student1}`).query(q).set(as('teacherB')).expect(404);
    });

    it('GET /sessions/my-sessions: PH qua childEmail thấy lịch của con', async () => {
      const res = await http().get('/sessions/my-sessions').set(as('parent2')).expect(200);
      expect(idsOf(res.body)).toContain(ids.s2);
      for (const s of res.body) expect(classOf(s)).toBe(ids.class2);
    });
  });
});
