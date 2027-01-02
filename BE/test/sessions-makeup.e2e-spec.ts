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
 * Buổi bù do GV gửi yêu cầu (mobile):
 * a) originalSessionId, b) báo HS/PH khi duyệt, c) GV tự huỷ yêu cầu,
 * d) check-conflict tính buổi dạy thay, e) GET /sessions/my-requests,
 * f) link thông báo duyệt cho GV, g) cancelReason trong GET /sessions/:id.
 *
 * Lớp 1: GV A, HS 1 (PH 1 qua childrenIds), HS 2 (PH 2 qua childEmail). Lớp 2: GV B, HS 3.
 */
describe('Sessions makeup requests (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let sessions: Model<SessionDocument>;
  let notifications: Model<NotificationDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const PASSWORD = 'Test123!';
  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
  let nextDay = 3;
  /** Mỗi buổi một ngày riêng, trong tương lai. */
  const slot = () => {
    const offset = nextDay++ * DAY;
    return { startTime: at(offset), endTime: at(offset + HOUR) };
  };

  const insertSession = async (fields: Record<string, unknown>) => {
    const s = await sessions.create({
      classId: new Types.ObjectId(ids.class1),
      status: 'approved',
      createdBy: new Types.ObjectId(ids.admin),
      ...fields,
    });
    return s._id.toString();
  };

  const makeupNotes = (sessionId: string, userId?: string) =>
    notifications
      .find({
        dedupeKey: new RegExp(`^session:makeup:${sessionId}:`),
        ...(userId ? { userId: new Types.ObjectId(userId) } : {}),
      })
      .lean()
      .exec();
  const movedNotes = (sessionId: string, userId: string) =>
    notifications.countDocuments({
      dedupeKey: new RegExp('^session:moved:' + sessionId + ':'),
      userId: new Types.ObjectId(userId),
    });

  /** GV A gửi yêu cầu học bù (pending). */
  const teacherRequest = async (extra: Record<string, unknown> = {}) => {
    const res = await http()
      .post('/sessions')
      .set(as('teacherA'))
      .send({ classId: ids.class1, type: 'makeup', room: 'P.201', ...slot(), ...extra })
      .expect(201);
    expect(res.body.status).toBe('pending');
    return res.body._id as string;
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
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));
    sessions = app.get<Model<SessionDocument>>(getModelToken(Session.name));
    notifications = app.get<Model<NotificationDocument>>(getModelToken(Notification.name));

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (key: string, role: UserRole, extra: Record<string, unknown> = {}) => ({
      name: key,
      email: `${key}@makeup-test.com`,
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
      mk('student3', UserRole.Student),
    ]);
    for (const u of created) ids[u.name] = u._id.toString();
    const parents = await users.create([
      mk('parent1', UserRole.Parent, { childrenIds: [ids.student1] }),
      mk('parent2', UserRole.Parent, { childEmail: 'Student2@makeup-test.com ' }),
    ]);
    for (const u of parents) ids[u.name] = u._id.toString();

    const [c1, c2] = await classes.create([
      {
        name: 'Lớp Bù 1',
        teacherId: new Types.ObjectId(ids.teacherA),
        studentIds: [new Types.ObjectId(ids.student1), new Types.ObjectId(ids.student2)],
      },
      {
        name: 'Lớp Bù 2',
        teacherId: new Types.ObjectId(ids.teacherB),
        studentIds: [new Types.ObjectId(ids.student3)],
      },
    ]);
    ids.class1 = c1._id.toString();
    ids.class2 = c2._id.toString();

    // Buổi gốc: đã huỷ (tương lai), đã qua, còn sắp tới; và 1 buổi đã huỷ của lớp 2.
    ids.cancelledFuture = await insertSession({
      startTime: new Date(Date.now() + DAY),
      endTime: new Date(Date.now() + DAY + HOUR),
      status: 'cancelled',
    });
    ids.past = await insertSession({
      startTime: new Date(Date.now() - 2 * DAY),
      endTime: new Date(Date.now() - 2 * DAY + HOUR),
    });
    ids.upcoming = await insertSession({
      startTime: new Date(Date.now() + 2 * DAY),
      endTime: new Date(Date.now() + 2 * DAY + HOUR),
    });
    ids.otherClassCancelled = await insertSession({
      classId: new Types.ObjectId(ids.class2),
      startTime: new Date(Date.now() - DAY),
      endTime: new Date(Date.now() - DAY + HOUR),
      status: 'cancelled',
    });

    for (const key of ['admin', 'teacherA', 'teacherB', 'student1', 'parent1']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@makeup-test.com`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('a) originalSessionId khi tạo buổi', () => {
    it('buổi gốc đã huỷ, cùng lớp: lưu originalSessionId; không gửi type thì type = makeup', async () => {
      const res = await http()
        .post('/sessions')
        .set(as('teacherA'))
        .send({ classId: ids.class1, originalSessionId: ids.cancelledFuture, ...slot() })
        .expect(201);
      expect(res.body.originalSessionId).toBe(ids.cancelledFuture);
      expect(res.body.type).toBe('makeup');
      expect(res.body.status).toBe('pending');
    });

    it('buổi gốc đã qua (chưa huỷ): hợp lệ', async () => {
      const res = await http()
        .post('/sessions')
        .set(as('teacherA'))
        .send({ classId: ids.class1, type: 'makeup', originalSessionId: ids.past, ...slot() })
        .expect(201);
      expect(res.body.originalSessionId).toBe(ids.past);
    });

    it.each([
      ['buổi gốc còn sắp tới, chưa huỷ', 'upcoming'],
      ['buổi gốc thuộc lớp khác', 'otherClassCancelled'],
    ])('%s => 400 SESSION_INVALID_ORIGINAL', async (_label, key) => {
      const res = await http()
        .post('/sessions')
        .set(as('teacherA'))
        .send({ classId: ids.class1, type: 'makeup', originalSessionId: ids[key], ...slot() })
        .expect(400);
      expect(res.body.code).toBe('SESSION_INVALID_ORIGINAL');
    });

    it('buổi gốc không tồn tại => 400 SESSION_INVALID_ORIGINAL', async () => {
      const res = await http()
        .post('/sessions')
        .set(as('teacherA'))
        .send({
          classId: ids.class1,
          originalSessionId: new Types.ObjectId().toString(),
          ...slot(),
        })
        .expect(400);
      expect(res.body.code).toBe('SESSION_INVALID_ORIGINAL');
    });

    it('admin gửi originalSessionId mà không chọn lớp => 400 SESSION_INVALID_ORIGINAL', async () => {
      const res = await http()
        .post('/sessions')
        .set(as('admin'))
        .send({ originalSessionId: ids.past, ...slot() })
        .expect(400);
      expect(res.body.code).toBe('SESSION_INVALID_ORIGINAL');
    });

    it('originalSessionId sai định dạng => 400', async () => {
      await http()
        .post('/sessions')
        .set(as('teacherA'))
        .send({ classId: ids.class1, originalSessionId: 'abc', ...slot() })
        .expect(400);
    });

    it('PATCH đổi originalSessionId cũng được kiểm', async () => {
      const id = await teacherRequest();
      const bad = await http()
        .patch(`/sessions/${id}`)
        .set(as('teacherA'))
        .send({ originalSessionId: ids.upcoming })
        .expect(400);
      expect(bad.body.code).toBe('SESSION_INVALID_ORIGINAL');
      const ok = await http()
        .patch(`/sessions/${id}`)
        .set(as('teacherA'))
        .send({ originalSessionId: ids.past })
        .expect(200);
      expect(ok.body.originalSessionId).toBe(ids.past);
    });
  });

  describe('b) duyệt buổi bù: báo HS và PH của lớp', () => {
    const familyOf1 = () => ['student1', 'parent1', 'student2', 'parent2'];

    it('admin duyệt: HS + PH (childrenIds và childEmail) nhận "Lịch học bù", GV gửi yêu cầu không nhận', async () => {
      const id = await teacherRequest();
      const res = await http()
        .patch(`/sessions/${id}`)
        .set(as('admin'))
        .send({ status: 'approved' })
        .expect(200);
      const start = new Date(res.body.startTime).toISOString();

      for (const who of familyOf1()) {
        const notes = await makeupNotes(id, ids[who]);
        expect(notes).toHaveLength(1);
        expect(notes[0].title).toBe('Lịch học bù');
        expect(notes[0].link).toBe('/(tabs)/schedule');
        expect(notes[0].body).toMatch(
          /^Lớp Lớp Bù 1: học bù \d{2}:\d{2}–\d{2}:\d{2} ngày \d{2}\/\d{2}\/\d{4}, phòng P\.201\.$/,
        );
      }
      const forStudent1 = await makeupNotes(id, ids.student1);
      expect(forStudent1[0].dedupeKey).toBe(`session:makeup:${id}:${start}:${ids.student1}`);
      // Phụ huynh: khoá theo học sinh
      const forParent2 = await makeupNotes(id, ids.parent2);
      expect(forParent2[0].dedupeKey).toBe(`session:makeup:${id}:${start}:${ids.student2}`);

      expect(await makeupNotes(id, ids.teacherA)).toHaveLength(0);
      expect(await makeupNotes(id, ids.student3)).toHaveLength(0);
      expect(await makeupNotes(id)).toHaveLength(4);

      // Duyệt lại cùng giờ: không gửi trùng
      await http().patch(`/sessions/${id}`).set(as('admin')).send({ status: 'approved' }).expect(200);
      expect(await makeupNotes(id)).toHaveLength(4);
    });

    it('GV dời giờ (về chờ duyệt) rồi admin duyệt lại: báo đổi lịch, không gửi lại lịch học bù', async () => {
      const id = await teacherRequest();
      await http().patch(`/sessions/${id}`).set(as('admin')).send({ status: 'approved' }).expect(200);
      const moved = await http()
        .patch(`/sessions/${id}`)
        .set(as('teacherA'))
        .send(slot())
        .expect(200);
      expect(moved.body.status).toBe('pending');
      // Đang chờ duyệt: chưa báo giờ mới
      expect(await makeupNotes(id)).toHaveLength(4);
      await http().patch(`/sessions/${id}`).set(as('admin')).send({ status: 'approved' }).expect(200);
      expect(await makeupNotes(id)).toHaveLength(4);
      expect(await movedNotes(id, ids.student1)).toBe(1);
    });

    it('admin dời giờ buổi bù đã duyệt: báo đổi lịch; chỉ sửa ghi chú thì không', async () => {
      const id = await teacherRequest();
      await http().patch(`/sessions/${id}`).set(as('admin')).send({ status: 'approved' }).expect(200);
      await http().patch(`/sessions/${id}`).set(as('admin')).send({ note: 'Mang vở' }).expect(200);
      expect(await movedNotes(id, ids.student1)).toBe(0);
      await http().patch(`/sessions/${id}`).set(as('admin')).send(slot()).expect(200);
      expect(await movedNotes(id, ids.student1)).toBe(1);
      expect(await makeupNotes(id, ids.student1)).toHaveLength(1);
    });

    it('admin tự tạo buổi bù (đã duyệt): báo HS/PH và cả GV của lớp', async () => {
      const res = await http()
        .post('/sessions')
        .set(as('admin'))
        .send({ classId: ids.class1, type: 'makeup', ...slot() })
        .expect(201);
      expect(res.body.status).toBe('approved');
      expect(await makeupNotes(res.body._id)).toHaveLength(5);
      const forTeacher = await makeupNotes(res.body._id, ids.teacherA);
      expect(forTeacher).toHaveLength(1);
      expect(forTeacher[0].body).not.toContain('phòng');
    });

    it('cancel-and-makeup của admin: buổi bù đã duyệt cũng báo HS/PH', async () => {
      const original = await insertSession(slot() as unknown as Record<string, unknown>);
      const makeup = slot();
      const res = await http()
        .post(`/sessions/${original}/cancel-and-makeup`)
        .set(as('admin'))
        .send({ reason: 'GV ốm', makeupStartTime: makeup.startTime, makeupEndTime: makeup.endTime })
        .expect(201);
      expect(res.body.makeupSession.status).toBe('approved');
      expect(await makeupNotes(res.body.makeupSessionId, ids.parent1)).toHaveLength(1);
    });

    it('không báo: buổi bù trong quá khứ, buổi thường, buổi bù bị từ chối', async () => {
      const past = await http()
        .post('/sessions')
        .set(as('admin'))
        .send({ classId: ids.class1, type: 'makeup', startTime: at(-3 * DAY), endTime: at(-3 * DAY + HOUR) })
        .expect(201);
      expect(await makeupNotes(past.body._id)).toHaveLength(0);

      const regular = await http()
        .post('/sessions')
        .set(as('admin'))
        .send({ classId: ids.class1, ...slot() })
        .expect(201);
      expect(await makeupNotes(regular.body._id)).toHaveLength(0);

      const rejected = await teacherRequest();
      await http()
        .patch(`/sessions/${rejected}`)
        .set(as('admin'))
        .send({ status: 'cancelled', cancelReason: 'Trùng phòng' })
        .expect(200);
      expect(await makeupNotes(rejected)).toHaveLength(0);
    });
  });

  describe('c) GV tự huỷ yêu cầu', () => {
    it('yêu cầu đang chờ do chính GV tạo: huỷ được, kèm lý do, không nhận thông báo "không được duyệt"', async () => {
      const id = await teacherRequest();
      const res = await http()
        .patch(`/sessions/${id}`)
        .set(as('teacherA'))
        .send({ status: 'cancelled', cancelReason: '  Lớp đổi lịch  ' })
        .expect(200);
      expect(res.body.status).toBe('cancelled');
      expect(res.body.cancelReason).toBe('Lớp đổi lịch');
      expect(res.body.cancelledBy).toBe(ids.teacherA);
      const review = await notifications
        .find({ dedupeKey: new RegExp(`^session:${id}:`) })
        .lean()
        .exec();
      expect(review).toHaveLength(0);
    });

    it('huỷ không kèm lý do cũng được', async () => {
      const id = await teacherRequest();
      await http().patch(`/sessions/${id}`).set(as('teacherA')).send({ status: 'cancelled' }).expect(200);
    });

    it('buổi đã duyệt, buổi chờ duyệt do admin tạo, hoặc đổi sang approved => 403 SESSION_FIELD_ADMIN_ONLY', async () => {
      const approved = await teacherRequest();
      await http().patch(`/sessions/${approved}`).set(as('admin')).send({ status: 'approved' }).expect(200);
      const r1 = await http()
        .patch(`/sessions/${approved}`)
        .set(as('teacherA'))
        .send({ status: 'cancelled' })
        .expect(403);
      expect(r1.body.code).toBe('SESSION_FIELD_ADMIN_ONLY');
      expect(r1.body.fields).toEqual(['status']);

      const byAdmin = await insertSession({ ...slot(), type: 'makeup', status: 'pending' });
      const r2 = await http()
        .patch(`/sessions/${byAdmin}`)
        .set(as('teacherA'))
        .send({ status: 'cancelled', cancelReason: 'x' })
        .expect(403);
      expect(r2.body.fields).toEqual(['status', 'cancelReason']);

      const own = await teacherRequest();
      const r3 = await http()
        .patch(`/sessions/${own}`)
        .set(as('teacherA'))
        .send({ status: 'approved' })
        .expect(403);
      expect(r3.body.fields).toEqual(['status']);
    });

    it('huỷ kèm đổi lớp => 403 chỉ báo trường lớp', async () => {
      const own = await teacherRequest();
      const res = await http()
        .patch(`/sessions/${own}`)
        .set(as('teacherA'))
        .send({ status: 'cancelled', classId: ids.class2 })
        .expect(403);
      expect(res.body.fields).toEqual(['classId']);
    });

    it('GV khác lớp => 404', async () => {
      const own = await teacherRequest();
      await http().patch(`/sessions/${own}`).set(as('teacherB')).send({ status: 'cancelled' }).expect(404);
    });
  });

  describe('d) check-conflict tính buổi dạy thay', () => {
    it('GV B được gán dạy 1 buổi của lớp 1: trùng giờ đó', async () => {
      const s = slot();
      const id = await insertSession({ ...s, teacherId: new Types.ObjectId(ids.teacherB) });
      const res = await http()
        .post('/sessions/check-conflict')
        .set(as('teacherB'))
        .send({ startTime: s.startTime, endTime: s.endTime })
        .expect(201);
      expect(res.body.hasConflict).toBe(true);
      expect(res.body.conflicts.map((c: { _id: string }) => c._id)).toContain(id);

      // excludeSessionId bỏ chính buổi đó
      const excluded = await http()
        .post('/sessions/check-conflict')
        .set(as('teacherB'))
        .send({ startTime: s.startTime, endTime: s.endTime, excludeSessionId: id })
        .expect(201);
      expect(excluded.body.hasConflict).toBe(false);
    });

    it('admin kiểm GV B cũng thấy buổi dạy thay; buổi đã huỷ không tính', async () => {
      const s = slot();
      await insertSession({ ...s, teacherId: new Types.ObjectId(ids.teacherB) });
      const res = await http()
        .post('/sessions/check-conflict')
        .set(as('admin'))
        .send({ teacherId: ids.teacherB, startTime: s.startTime, endTime: s.endTime })
        .expect(201);
      expect(res.body.hasConflict).toBe(true);

      const c = slot();
      await insertSession({ ...c, teacherId: new Types.ObjectId(ids.teacherB), status: 'cancelled' });
      const none = await http()
        .post('/sessions/check-conflict')
        .set(as('teacherB'))
        .send({ startTime: c.startTime, endTime: c.endTime })
        .expect(201);
      expect(none.body.hasConflict).toBe(false);
    });

    it('buổi lớp mình đã gán GV khác dạy thay: GV gốc rảnh; buổi chưa gán người dạy vẫn tính', async () => {
      const s = slot();
      // Buổi lớp 1 (GV A) giao cho GV B dạy thay
      await insertSession({ ...s, teacherId: new Types.ObjectId(ids.teacherB) });
      const free = await http()
        .post('/sessions/check-conflict')
        .set(as('teacherA'))
        .send({ startTime: s.startTime, endTime: s.endTime })
        .expect(201);
      expect(free.body.hasConflict).toBe(false);

      // Buổi lớp 1 không có teacherId: tính cho GV của lớp
      const u = slot();
      const unassigned = await insertSession(u as unknown as Record<string, unknown>);
      const busy = await http()
        .post('/sessions/check-conflict')
        .set(as('teacherA'))
        .send({ startTime: u.startTime, endTime: u.endTime })
        .expect(201);
      expect(busy.body.conflicts.map((c: { _id: string }) => c._id)).toEqual([unassigned]);

      // Buổi lớp 1 gán chính GV A: vẫn tính
      const own = slot();
      const ownId = await insertSession({ ...own, teacherId: new Types.ObjectId(ids.teacherA) });
      const busyOwn = await http()
        .post('/sessions/check-conflict')
        .set(as('admin'))
        .send({ teacherId: ids.teacherA, startTime: own.startTime, endTime: own.endTime })
        .expect(201);
      expect(busyOwn.body.conflicts.map((c: { _id: string }) => c._id)).toEqual([ownId]);
    });

    it('GV không có lớp nào vẫn kiểm được buổi dạy thay (không trả rỗng sớm)', async () => {
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      const sub = await users.create({
        name: 'teacherSub',
        email: 'teachersub@makeup-test.com',
        passwordHash: await bcrypt.hash(PASSWORD, 10),
        role: UserRole.Teacher,
        status: UserStatus.Active,
      });
      const login = await http()
        .post('/auth/login')
        .send({ email: 'teachersub@makeup-test.com', password: PASSWORD })
        .expect(201);
      const s = slot();
      await insertSession({ ...s, teacherId: sub._id });
      const res = await http()
        .post('/sessions/check-conflict')
        .set({ Authorization: `Bearer ${login.body.accessToken}` })
        .send({ startTime: s.startTime, endTime: s.endTime })
        .expect(201);
      expect(res.body.hasConflict).toBe(true);
    });
  });

  describe('e) GET /sessions/my-requests', () => {
    it('chỉ buổi bù/kiểm tra do chính GV tạo, mới nhất trước, kèm tên lớp, lý do, buổi gốc', async () => {
      const first = await teacherRequest({ originalSessionId: ids.past });
      const exam = await teacherRequest({ type: 'exam' });
      const rejected = await teacherRequest();
      await http()
        .patch(`/sessions/${rejected}`)
        .set(as('admin'))
        .send({ status: 'cancelled', cancelReason: 'Trùng phòng' })
        .expect(200);
      // Buổi thường của GV A và buổi bù do admin tạo: không có trong danh sách
      const regular = await http()
        .post('/sessions')
        .set(as('teacherA'))
        .send({ classId: ids.class1, type: 'regular', ...slot() })
        .expect(201);
      const byAdmin = await insertSession({ ...slot(), type: 'makeup' });

      const res = await http().get('/sessions/my-requests').set(as('teacherA')).expect(200);
      const list: Array<{
        _id: string;
        type: string;
        createdBy: string;
        cancelledBy?: string;
        cancelReason?: string;
        originalSessionId?: string;
        classId: { name: string };
      }> = res.body;
      const listIds = list.map((s) => s._id);
      expect(listIds).toEqual(expect.arrayContaining([first, exam, rejected]));
      expect(listIds).not.toContain(regular.body._id);
      expect(listIds).not.toContain(byAdmin);
      for (const s of list) {
        expect(['makeup', 'exam']).toContain(s.type);
        expect(s.createdBy).toBe(ids.teacherA);
      }
      // mới nhất trước
      expect(listIds.indexOf(rejected)).toBeLessThan(listIds.indexOf(exam));
      expect(listIds.indexOf(exam)).toBeLessThan(listIds.indexOf(first));

      const r = list.find((s) => s._id === rejected)!;
      expect(r.classId.name).toBe('Lớp Bù 1');
      expect(r.cancelReason).toBe('Trùng phòng');
      expect(r.cancelledBy).toBe(ids.admin);
      expect(list.find((s) => s._id === first)!.originalSessionId).toBe(ids.past);
      expect(JSON.stringify(list)).not.toContain('@makeup-test.com');
    });

    it('lọc theo status', async () => {
      const pending = await http()
        .get('/sessions/my-requests?status=pending')
        .set(as('teacherA'))
        .expect(200);
      expect(pending.body.length).toBeGreaterThan(0);
      for (const s of pending.body) expect(s.status).toBe('pending');
      const cancelled = await http()
        .get('/sessions/my-requests?status=cancelled')
        .set(as('teacherA'))
        .expect(200);
      for (const s of cancelled.body) expect(s.status).toBe('cancelled');
      await http().get('/sessions/my-requests?status=abc').set(as('teacherA')).expect(400);
    });

    it('GV khác không thấy yêu cầu của GV A; admin/HS => 403', async () => {
      const res = await http().get('/sessions/my-requests').set(as('teacherB')).expect(200);
      expect(res.body).toEqual([]);
      await http().get('/sessions/my-requests').set(as('admin')).expect(403);
      await http().get('/sessions/my-requests').set(as('student1')).expect(403);
    });

    it('tối đa 100', async () => {
      const base = Date.now() + 400 * DAY;
      await sessions.insertMany(
        Array.from({ length: 105 }, (_, i) => ({
          classId: new Types.ObjectId(ids.class1),
          type: 'makeup',
          status: 'pending',
          createdBy: new Types.ObjectId(ids.teacherA),
          startTime: new Date(base + i * HOUR),
          endTime: new Date(base + i * HOUR + HOUR / 2),
        })),
      );
      const res = await http().get('/sessions/my-requests').set(as('teacherA')).expect(200);
      expect(res.body).toHaveLength(100);
    });
  });

  describe('f) + g) thông báo duyệt cho GV và lý do trong GET /sessions/:id', () => {
    it('duyệt / không duyệt buổi bù: thông báo cho GV có link /makeup', async () => {
      const approved = await teacherRequest();
      await http().patch(`/sessions/${approved}`).set(as('admin')).send({ status: 'approved' }).expect(200);
      const a = await notifications
        .findOne({ userId: new Types.ObjectId(ids.teacherA), dedupeKey: `session:${approved}:approved` })
        .lean()
        .exec();
      expect(a?.link).toBe('/makeup');

      const rejected = await teacherRequest();
      await http()
        .patch(`/sessions/${rejected}`)
        .set(as('admin'))
        .send({ status: 'cancelled', cancelReason: 'Hết phòng' })
        .expect(200);
      const r = await notifications
        .findOne({ userId: new Types.ObjectId(ids.teacherA), dedupeKey: `session:${rejected}:cancelled` })
        .lean()
        .exec();
      expect(r?.link).toBe('/makeup');
      expect(r?.body).toMatch(/Lý do: Hết phòng$/);

      // GV xem lại buổi bị từ chối: có lý do
      const detail = await http().get(`/sessions/${rejected}`).set(as('teacherA')).expect(200);
      expect(detail.body.cancelReason).toBe('Hết phòng');
    });

    it('buổi thường được duyệt: link về lịch', async () => {
      const res = await http()
        .post('/sessions')
        .set(as('teacherA'))
        .send({ classId: ids.class1, type: 'regular', ...slot() })
        .expect(201);
      await http().patch(`/sessions/${res.body._id}`).set(as('admin')).send({ status: 'approved' }).expect(200);
      const n = await notifications
        .findOne({ dedupeKey: `session:${res.body._id}:approved` })
        .lean()
        .exec();
      expect(n?.link).toBe('/(tabs)/schedule');
    });
  });
});
