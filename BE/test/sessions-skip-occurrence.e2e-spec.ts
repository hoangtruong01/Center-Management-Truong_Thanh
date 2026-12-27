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
  Attendance,
  AttendanceDocument,
} from '../src/attendance/schemas/attendance.schema';
import {
  Notification,
  NotificationDocument,
} from '../src/notifications/schemas/notification.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { addDaysToDateKey, vnDateKey, vnDateTime } from '../src/utils/vn-time';

/**
 * "Nghỉ buổi này" (POST /sessions/skip-occurrence, chỉ admin) + thông báo khi huỷ buổi đã duyệt.
 * Lớp học mọi ngày trong tuần 18:00–19:30 (giờ VN). Ngày test tính từ hôm nay, không cố định.
 */
describe('Sessions: nghỉ buổi trong lịch cố định (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let sessions: Model<SessionDocument>;
  let attendance: Model<AttendanceDocument>;
  let notifications: Model<NotificationDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const PASSWORD = 'Test123!';
  const SLOT = '18:00';
  const today = vnDateKey(new Date());
  /** Ngày thứ n kể từ hôm nay (giờ VN), mỗi test dùng một ngày riêng. */
  const day = (n: number) => addDaysToDateKey(today, n);

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const skip = (body: Record<string, unknown>, who = 'admin') =>
    http().post('/sessions/skip-occurrence').set(as(who)).send(body);
  const valid = (date: string) => ({
    classId: ids.class1,
    date,
    startTime: SLOT,
    reason: 'Nghỉ lễ',
  });
  const cancelNotes = (sessionId: string) =>
    notifications
      .find({ dedupeKey: { $regex: `^session:cancelled:${sessionId}:` } })
      .lean();
  const slotSessions = (date: string) =>
    sessions.find({ classId: ids.class1, dateKey: date, slotKey: SLOT }).lean();
  const seedSession = (date: string, status: string) =>
    sessions.create({
      classId: new Types.ObjectId(ids.class1),
      startTime: vnDateTime(date, SLOT),
      endTime: vnDateTime(date, '19:30'),
      status,
      type: 'regular',
      createdBy: new Types.ObjectId(ids.admin),
    });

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
    attendance = app.get<Model<AttendanceDocument>>(getModelToken(Attendance.name));
    notifications = app.get<Model<NotificationDocument>>(getModelToken(Notification.name));
    await sessions.syncIndexes();

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (key: string, role: UserRole, extra: Record<string, unknown> = {}) => ({
      name: key,
      email: `${key}@skip-test.com`,
      passwordHash,
      role,
      status: UserStatus.Active,
      ...extra,
    });
    for (const u of await users.create([
      mk('admin', UserRole.Admin),
      mk('teacher', UserRole.Teacher),
      mk('student', UserRole.Student),
    ])) {
      ids[u.name] = u._id.toString();
    }
    const [parent] = await users.create([
      mk('parent', UserRole.Parent, { childrenIds: [ids.student] }),
    ]);
    ids.parent = parent._id.toString();

    const [c1] = await classes.create([
      {
        name: 'Toán 9A',
        teacherId: new Types.ObjectId(ids.teacher),
        studentIds: [new Types.ObjectId(ids.student)],
        schedule: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
          dayOfWeek,
          startTime: SLOT,
          endTime: '19:30',
          room: 'P2',
        })),
      },
    ]);
    ids.class1 = c1._id.toString();

    for (const key of ['admin', 'teacher', 'student', 'parent']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@skip-test.com`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('kiểm tra đầu vào và quyền', () => {
    it('lý do bắt buộc, trim, 1–200 ký tự; ngày/giờ đúng định dạng', async () => {
      const base = valid(day(30));
      await skip({ ...base, reason: undefined }).expect(400);
      await skip({ ...base, reason: '    ' }).expect(400);
      await skip({ ...base, reason: 'x'.repeat(201) }).expect(400);
      await skip({ ...base, date: '30/12/2026' }).expect(400);
      await skip({ ...base, startTime: '6:00' }).expect(400);
      await skip({ ...base, classId: 'abc' }).expect(400);
      expect(await slotSessions(day(30))).toHaveLength(0);
    });

    it('chỉ admin: GV, HS, PH nhận 403', async () => {
      for (const who of ['teacher', 'student', 'parent']) {
        await skip(valid(day(30)), who).expect(403);
      }
    });

    it('lớp không tồn tại → 404', async () => {
      const res = await skip({ ...valid(day(30)), classId: new Types.ObjectId().toString() }).expect(404);
      expect(res.body.message).toBe('Không tìm thấy dữ liệu');
    });

    it('giờ không có trong lịch cố định, hoặc ngày không có thật → 400', async () => {
      const wrongTime = await skip({ ...valid(day(30)), startTime: '07:00' }).expect(400);
      expect(wrongTime.body.code).toBe('SESSION_NOT_IN_SCHEDULE');
      const nextYear = Number(today.slice(0, 4)) + 1;
      const fake = await skip(valid(`${nextYear}-02-30`)).expect(400);
      expect(fake.body.code).toBe('SESSION_NOT_IN_SCHEDULE');
    });
  });

  describe('cho nghỉ', () => {
    it('ô chưa có buổi: tạo buổi thường đã huỷ, báo HS, PH, GV; gọi lại không tạo trùng, không báo lại', async () => {
      const date = day(2);
      const first = await skip({ ...valid(date), reason: '  Giáo viên ốm  ' }).expect(201);
      expect(first.body).toMatchObject({
        status: 'cancelled',
        type: 'regular',
        cancelReason: 'Giáo viên ốm',
        cancelledBy: ids.admin,
        isActive: false,
        dateKey: date,
        slotKey: SLOT,
        room: 'P2',
      });
      expect(new Date(first.body.startTime).toISOString()).toBe(vnDateTime(date, SLOT).toISOString());
      expect(new Date(first.body.endTime).toISOString()).toBe(vnDateTime(date, '19:30').toISOString());

      const notes = await cancelNotes(first.body._id);
      expect(notes.map((n) => n.userId!.toString()).sort()).toEqual(
        [ids.student, ids.parent, ids.teacher].sort(),
      );
      for (const n of notes) {
        expect(n.type).toBe('warning');
        expect(n.body).toContain('Toán 9A');
        expect(n.body).toContain('18:00–19:30');
        expect(n.body).toContain('Giáo viên ốm');
      }

      const again = await skip(valid(date)).expect(201);
      expect(again.body._id).toBe(first.body._id);
      expect(again.body.cancelReason).toBe('Giáo viên ốm');
      expect(await slotSessions(date)).toHaveLength(1);
      expect(await cancelNotes(first.body._id)).toHaveLength(3);
    });

    it('2 request song song cho cùng ô → đúng 1 buổi, mỗi người 1 thông báo', async () => {
      const date = day(3);
      const results = await Promise.all([skip(valid(date)), skip(valid(date)), skip(valid(date))]);
      results.forEach((r) => expect(r.status).toBe(201));
      expect(new Set(results.map((r) => r.body._id)).size).toBe(1);
      const list = await slotSessions(date);
      expect(list).toHaveLength(1);
      expect(list[0].status).toBe('cancelled');
      expect(await cancelNotes(results[0].body._id)).toHaveLength(3);
    });

    it('ô đã có buổi approved → chính buổi đó chuyển sang cancelled và có thông báo', async () => {
      const date = day(4);
      const seeded = await seedSession(date, 'approved');
      const res = await skip(valid(date)).expect(201);
      expect(res.body._id).toBe(seeded._id.toString());
      expect(res.body.status).toBe('cancelled');
      expect(await slotSessions(date)).toHaveLength(1);
      expect(await cancelNotes(res.body._id)).toHaveLength(3);
    });

    it('ô có buổi pending → huỷ và vẫn báo, vì HS đang thấy ô lịch cố định', async () => {
      const date = day(5);
      const seeded = await seedSession(date, 'pending');
      const res = await skip(valid(date)).expect(201);
      expect(res.body._id).toBe(seeded._id.toString());
      expect(res.body.status).toBe('cancelled');
      expect(await cancelNotes(res.body._id)).toHaveLength(3);
    });

    it.each([
      ['giờ của ô', 40, SLOT],
      ['giờ của buổi', 41, '18:30'],
    ])(
      'buổi đã xê dịch trong ô (18:30-20:00), gửi %s → huỷ đúng buổi đó, không tạo thêm',
      async (_, n, startTime) => {
        const date = day(n);
        const seeded = await sessions.create({
          classId: new Types.ObjectId(ids.class1),
          startTime: vnDateTime(date, '18:30'),
          endTime: vnDateTime(date, '20:00'),
          status: 'approved',
          type: 'regular',
        });
        // Gọi 2 lần: lần sau trả lại buổi đã nghỉ.
        for (const res of [
          await skip({ ...valid(date), startTime }),
          await skip({ ...valid(date), startTime }),
        ]) {
          expect([res.status, res.body._id, res.body.status]).toEqual([
            201,
            String(seeded._id),
            'cancelled',
          ]);
        }
        expect(
          await sessions.countDocuments({ classId: ids.class1, dateKey: date }),
        ).toBe(1);
        const notes = await cancelNotes(String(seeded._id));
        expect(notes).toHaveLength(3);
        expect(notes[0].body).toContain('18:30–20:00');
      },
    );

    it('GV đang xin dời trong ô (18:00 sang 18:30) → huỷ, báo HS, PH, GV theo giờ của ô', async () => {
      const date = day(43);
      const seeded = await seedSession(date, 'approved');
      const asked = await http()
        .patch(`/sessions/${String(seeded._id)}`)
        .set(as('teacher'))
        .send({
          startTime: vnDateTime(date, '18:30').toISOString(),
          endTime: vnDateTime(date, '20:00').toISOString(),
        })
        .expect(200);
      expect(asked.body.status).toBe('pending');
      const res = await skip(valid(date)).expect(201);
      expect(res.body).toMatchObject({ _id: String(seeded._id), status: 'cancelled' });
      const notes = await cancelNotes(res.body._id);
      expect(notes.map((n) => String(n.userId)).sort()).toEqual(
        [ids.student, ids.parent, ids.teacher].sort(),
      );
      for (const n of notes) expect(n.body).toContain('nghỉ buổi 18:00–19:30');
    });

    it.each([
      ['qua nửa đêm', '22:00', '00:30'],
      ['gõ nhầm giờ kết thúc', '18:00', '08:00'],
    ])(
      'ô %s (%s-%s): vẫn cho nghỉ được, gọi lại không tạo thêm',
      async (_, startTime, endTime) => {
        const c = await app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name)).create({
          name: 'Lớp đêm',
          teacherId: new Types.ObjectId(ids.teacher),
          studentIds: [new Types.ObjectId(ids.student)],
          schedule: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, startTime, endTime })),
        });
        const classId = String(c._id);
        const body = { ...valid(day(3)), classId, startTime };
        const first = await skip(body).expect(201);
        expect(first.body.status).toBe('cancelled');
        expect((await skip(body).expect(201)).body._id).toBe(first.body._id);
        expect(await sessions.countDocuments({ classId })).toBe(1);
        expect(await cancelNotes(first.body._id)).toHaveLength(3);
      },
    );

    describe('lớp có 2 ca liền nhau (18:00-19:30, 19:30-21:00)', () => {
      let lop: string;
      const add = async (n: number, from: string, to: string, status = 'approved') =>
        String(
          (
            await sessions.create({
              classId: new Types.ObjectId(lop),
              startTime: vnDateTime(day(n), from),
              endTime: vnDateTime(day(n), to),
              status,
              type: 'regular',
            })
          )._id,
        );
      const statusOf = async (id: string) => (await sessions.findById(id).lean())!.status;
      const skipAt = (n: number, startTime: string) =>
        skip({ ...valid(day(n)), classId: lop, startTime });
      const countOn = (n: number) => sessions.countDocuments({ classId: lop, dateKey: day(n) });

      beforeAll(async () => {
        const c = await app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name)).create({
          name: 'Lý 9',
          // GV riêng: GV chung đã bận 18:00 hằng ngày với lớp Toán 9A.
          teacherId: new Types.ObjectId(),
          studentIds: [new Types.ObjectId(ids.student)],
          schedule: [0, 1, 2, 3, 4, 5, 6].flatMap((dayOfWeek) => [
            { dayOfWeek, startTime: '18:00', endTime: '19:30' },
            { dayOfWeek, startTime: '19:30', endTime: '21:00' },
          ]),
        });
        lop = c._id.toString();
      });

      it('ca sau lấn sang ca đầu vài phút: cho nghỉ ca đầu không động tới ca sau', async () => {
        const late = await add(2, '19:20', '20:50');
        const res = await skipAt(2, '18:00').expect(201);
        expect(res.body._id).not.toBe(late);
        expect(res.body.startTime).toBe(vnDateTime(day(2), '18:00').toISOString());
        expect(await statusOf(late)).toBe('approved');
        // Rồi cho nghỉ ca sau: đúng buổi đã xê dịch, không tạo thêm.
        expect((await skipAt(2, '19:30').expect(201)).body._id).toBe(late);
        expect(await countOn(2)).toBe(2);
      });

      it('ca đầu dời muộn 10 phút: cho nghỉ ca sau không động tới ca đầu; gọi lại ca đầu trả đúng buổi', async () => {
        const first = await add(3, '18:10', '19:40');
        const second = await add(3, '19:40', '21:00');
        expect((await skipAt(3, '19:30').expect(201)).body._id).toBe(second);
        expect(await statusOf(first)).toBe('approved');
        expect((await skipAt(3, '18:00').expect(201)).body._id).toBe(first);
        expect((await skipAt(3, '18:00').expect(201)).body._id).toBe(first);
        expect(await countOn(3)).toBe(2);
      });

      describe('ca đầu dời lấn ca sau hơn nửa (18:50-20:20)', () => {
        const shift = async (n: number) => {
          const id = await add(n, '18:00', '19:30');
          const res = await http()
            .patch(`/sessions/${id}`)
            .set(as('admin'))
            .send({
              startTime: vnDateTime(day(n), '18:50').toISOString(),
              endTime: vnDateTime(day(n), '20:20').toISOString(),
            })
            .expect(200);
          expect(res.body.fixedStart).toBe(vnDateTime(day(n), '18:00').toISOString());
          return id;
        };

        it('cho nghỉ ca sau: ca đầu vẫn học, ca sau có buổi nghỉ riêng; cho nghỉ ca đầu thì đúng buổi đó', async () => {
          const first = await shift(9);
          const res = await skipAt(9, '19:30').expect(201);
          expect(res.body._id).not.toBe(first);
          expect(res.body.startTime).toBe(vnDateTime(day(9), '19:30').toISOString());
          expect(await statusOf(first)).toBe('approved');
          expect((await skipAt(9, '19:30').expect(201)).body._id).toBe(res.body._id);
          expect((await skipAt(9, '18:00').expect(201)).body._id).toBe(first);
          expect(await countOn(9)).toBe(2);
        });

        it('ca đầu đã nghỉ từ trước: cho nghỉ ca sau vẫn ghi buổi nghỉ và báo', async () => {
          const first = await shift(10);
          await skipAt(10, '18:00').expect(201);
          const res = await skipAt(10, '19:30').expect(201);
          expect(res.body._id).not.toBe(first);
          expect(await cancelNotes(res.body._id)).toHaveLength(3);
        });
      });

      it('buổi cũ chưa ghi ô gốc: tính theo ca giao giờ nhiều nhất như trước', async () => {
        const id = await add(11, '18:50', '20:20');
        await sessions.collection.updateOne(
          { _id: new Types.ObjectId(id) },
          { $unset: { fixedStart: 1 } },
        );
        expect((await skipAt(11, '19:30').expect(201)).body._id).toBe(id);
      });

      it('ô có cả buổi đúng giờ và buổi xê dịch đang mở: nghỉ cả hai, mỗi buổi báo một lần', async () => {
        const exact = await add(4, '18:00', '18:40');
        const shifted = await add(4, '18:45', '19:25');
        const next = await add(4, '19:30', '21:00');
        expect((await skipAt(4, '18:00').expect(201)).body._id).toBe(exact);
        expect([await statusOf(exact), await statusOf(shifted), await statusOf(next)]).toEqual([
          'cancelled',
          'cancelled',
          'approved',
        ]);
        expect(await cancelNotes(exact)).toHaveLength(3);
        expect(await cancelNotes(shifted)).toHaveLength(3);
      });

      it('buổi đúng giờ đã nghỉ, buổi xê dịch còn mở: nghỉ nốt buổi còn mở', async () => {
        await add(5, '18:00', '19:30', 'cancelled');
        const shifted = await add(5, '18:20', '19:30');
        expect((await skipAt(5, '18:00').expect(201)).body._id).toBe(shifted);
        expect(await statusOf(shifted)).toBe('cancelled');
        expect(await countOn(5)).toBe(2);
      });

      it('buổi xê dịch đã điểm danh → 409, không tạo buổi nghỉ', async () => {
        const shifted = await add(6, '18:20', '19:30');
        await attendance.create({
          sessionId: new Types.ObjectId(shifted),
          studentId: new Types.ObjectId(ids.student),
          status: 'present',
        });
        const res = await skipAt(6, '18:00').expect(409);
        expect(res.body.code).toBe('SESSION_ALREADY_HELD');
        expect(await countOn(6)).toBe(1);
      });

      it('buổi vừa bị dời khỏi ô đúng lúc cho nghỉ: buổi đã dời vẫn học, ô cũ nghỉ', async () => {
        const id = await add(7, '18:00', '19:30');
        const real = sessions.findOneAndUpdate.bind(sessions);
        jest.spyOn(sessions, 'findOneAndUpdate').mockImplementationOnce(((...args: any[]) => ({
          exec: async () => {
            await sessions.updateOne(
              { _id: id },
              { startTime: vnDateTime(day(8), '08:00'), endTime: vnDateTime(day(8), '09:30') },
            );
            return (real as any)(...args).exec();
          },
        })) as never);
        const res = await skipAt(7, '18:00').expect(201);
        jest.restoreAllMocks();
        expect(res.body).toMatchObject({ status: 'cancelled' });
        expect(res.body._id).not.toBe(id);
        expect(await statusOf(id)).toBe('approved');
      });
    });

    it('buổi thường ngoài ô cố định → 400, buổi giữ nguyên', async () => {
      const date = day(42);
      const extra = await sessions.create({
        classId: new Types.ObjectId(ids.class1),
        startTime: vnDateTime(date, '08:00'),
        endTime: vnDateTime(date, '09:30'),
        status: 'approved',
        type: 'regular',
      });
      const res = await skip({ ...valid(date), startTime: '08:00' }).expect(400);
      expect(res.body.code).toBe('SESSION_NOT_IN_SCHEDULE');
      expect((await sessions.findById(extra._id).lean())!.status).toBe('approved');
    });

    it('buổi đã bắt đầu → 409 "Buổi đã diễn ra, không cho nghỉ được"', async () => {
      const res = await skip(valid(day(-1))).expect(409);
      expect(res.body).toMatchObject({
        code: 'SESSION_ALREADY_HELD',
        message: 'Buổi đã diễn ra, không cho nghỉ được',
      });
      expect(await slotSessions(day(-1))).toHaveLength(0);
    });

    it('buổi đã xê dịch và đã bắt đầu → 409, buổi giữ nguyên', async () => {
      const date = day(-1);
      const past = await sessions.create({
        classId: new Types.ObjectId(ids.class1),
        startTime: vnDateTime(date, '18:30'),
        endTime: vnDateTime(date, '20:00'),
        status: 'approved',
        type: 'regular',
      });
      const res = await skip({ ...valid(date), startTime: '18:30' }).expect(409);
      expect(res.body.code).toBe('SESSION_ALREADY_HELD');
      expect((await sessions.findById(past._id).lean())!.status).toBe('approved');
      await past.deleteOne();
    });

    it('admin khác vừa cho nghỉ xong: giữ lý do của họ, không báo lại', async () => {
      const date = day(12);
      const seeded = await seedSession(date, 'approved');
      const real = sessions.findOneAndUpdate.bind(sessions);
      jest.spyOn(sessions, 'findOneAndUpdate').mockImplementationOnce(((...args: any[]) => ({
        exec: async () => {
          await sessions.updateOne(
            { _id: seeded._id },
            { status: 'cancelled', cancelReason: 'Mất điện' },
          );
          return (real as any)(...args).exec();
        },
      })) as never);
      const res = await skip(valid(date)).expect(201);
      jest.restoreAllMocks();
      expect(res.body).toMatchObject({ _id: String(seeded._id), cancelReason: 'Mất điện' });
      expect(await cancelNotes(res.body._id)).toHaveLength(0);
    });

    it('ô vừa có buổi đúng lúc đang ghi: cho nghỉ chính buổi đó', async () => {
      const date = day(13);
      let seeded = '';
      jest.spyOn(sessions, 'updateOne').mockImplementationOnce((() => ({
        exec: async () => {
          seeded = String((await seedSession(date, 'approved'))._id);
          throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
        },
      })) as never);
      const res = await skip(valid(date)).expect(201);
      jest.restoreAllMocks();
      expect(res.body).toMatchObject({ _id: seeded, status: 'cancelled' });
      expect(await slotSessions(date)).toHaveLength(1);
    });

    it('buổi đã có bản ghi điểm danh → 409, buổi giữ nguyên', async () => {
      const date = day(6);
      const seeded = await seedSession(date, 'approved');
      await attendance.create({
        sessionId: seeded._id,
        studentId: new Types.ObjectId(ids.student),
        status: 'present',
      });
      const res = await skip(valid(date)).expect(409);
      expect(res.body.message).toBe('Buổi đã diễn ra, không cho nghỉ được');
      expect((await sessions.findById(seeded._id).lean())!.status).toBe('approved');
    });

    it('khôi phục bằng PATCH status approved, rồi cho nghỉ lại vẫn dùng đúng buổi đó', async () => {
      const date = day(7);
      const skipped = await skip(valid(date)).expect(201);
      const restored = await http()
        .patch(`/sessions/${skipped.body._id}`)
        .set(as('admin'))
        .send({ status: 'approved' })
        .expect(200);
      expect(restored.body).toMatchObject({ status: 'approved', isActive: true });

      // Ô đã có buổi hoạt động: tạo thêm buổi thường cùng giờ bị chặn
      await http()
        .post('/sessions')
        .set(as('admin'))
        .send({
          classId: ids.class1,
          startTime: vnDateTime(date, SLOT).toISOString(),
          endTime: vnDateTime(date, '19:30').toISOString(),
        })
        .expect(409);

      const again = await skip(valid(date)).expect(201);
      expect(again.body._id).toBe(skipped.body._id);
      expect(again.body.status).toBe('cancelled');
      expect(await slotSessions(date)).toHaveLength(1);
      // Đã báo ở lần nghỉ đầu (khoá theo buổi): không báo trùng.
      expect(await cancelNotes(skipped.body._id)).toHaveLength(3);
    });

    it('khôi phục bị chặn 409 khi ô đã có buổi hoạt động khác', async () => {
      const date = day(8);
      const skipped = await skip(valid(date)).expect(201);
      await seedSession(date, 'approved');
      await http()
        .patch(`/sessions/${skipped.body._id}`)
        .set(as('admin'))
        .send({ status: 'approved' })
        .expect(409);
    });
  });

  describe('thống kê điểm danh bỏ buổi đã huỷ', () => {
    it('bản ghi của buổi sau đó bị huỷ không tính vào statistics và streak', async () => {
      // So chênh lệch trước/sau: test khác trong file đã tạo bản ghi điểm danh cho HS này.
      const statsOf = async (who: string, query: Record<string, string> = {}) =>
        (await http().get('/attendance/statistics').query(query).set(as(who)).expect(200)).body;
      const streakOf = async () =>
        (await http().get('/attendance/streak').set(as('student')).expect(200)).body;
      const before = await statsOf('student');
      const streakBefore = await streakOf();

      // Buổi đã học (approved, có mặt) và buổi bị huỷ sau khi lỡ có bản ghi vắng.
      const held = await seedSession(day(-3), 'approved');
      const laterCancelled = await seedSession(day(-2), 'approved');
      await attendance.create([
        {
          sessionId: held._id,
          studentId: new Types.ObjectId(ids.student),
          status: 'present',
        },
        {
          sessionId: laterCancelled._id,
          studentId: new Types.ObjectId(ids.student),
          status: 'absent',
        },
      ]);
      await sessions.updateOne(
        { _id: laterCancelled._id },
        { $set: { status: 'cancelled' } },
      );

      // Chỉ buổi đã học được cộng thêm: +1 có mặt, vắng không đổi.
      const expected = {
        present: before.present + 1,
        absent: before.absent,
        total: before.total + 1,
      };
      expect(await statsOf('student')).toMatchObject(expected);
      expect(await statsOf('parent', { studentId: ids.student })).toMatchObject(expected);

      const streak = await streakOf();
      expect(streak.totalPresent).toBe(streakBefore.totalPresent + 1);
      expect(streak.totalSessions).toBe(streakBefore.totalSessions + 1);
    });
  });

  describe('PATCH huỷ buổi', () => {
    it('admin chuyển buổi approved sang cancelled → báo HS, PH, GV kèm lý do', async () => {
      const seeded = await seedSession(day(9), 'approved');
      await http()
        .patch(`/sessions/${seeded._id.toString()}`)
        .set(as('admin'))
        .send({ status: 'cancelled', cancelReason: 'Mất điện' })
        .expect(200);
      const notes = await cancelNotes(seeded._id.toString());
      expect(notes).toHaveLength(3);
      expect(notes.every((n) => n.body?.includes('Mất điện'))).toBe(true);
    });

    it('huỷ buổi pending, hoặc buổi vốn đã cancelled → không gửi thông báo lớp nghỉ', async () => {
      const pending = await seedSession(day(10), 'pending');
      await http()
        .patch(`/sessions/${pending._id.toString()}`)
        .set(as('admin'))
        .send({ status: 'cancelled' })
        .expect(200);
      expect(await cancelNotes(pending._id.toString())).toHaveLength(0);

      const cancelled = await seedSession(day(11), 'cancelled');
      await http()
        .patch(`/sessions/${cancelled._id.toString()}`)
        .set(as('admin'))
        .send({ status: 'cancelled', cancelReason: 'Ghi chú thêm' })
        .expect(200);
      expect(await cancelNotes(cancelled._id.toString())).toHaveLength(0);
    });
  });
});
