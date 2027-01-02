import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AttendanceService } from '../src/attendance/attendance.service';
import { pushTextFor } from '../src/push/push.service';
import { vnDateKey } from '../src/utils/vn-time';

type Json = any;
const MIN = 60_000;

/** Khoá điểm danh (30 phút sau giờ tan) mới tính vắng; nhắc GV điểm danh. */
describe('ATT-06: tự ghi vắng và nhắc điểm danh (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const id: Record<string, string> = {};
  const token: Record<string, string> = {};
  let toan: string;

  const m = (name: string) => app.get<Model<any>>(getModelToken(name));
  const get = async (who: string, url: string) => {
    const res = await request(app.getHttpServer())
      .get(url)
      .auth(token[who], { type: 'bearer' });
    expect(res.status).toBe(200);
    return res.body as Json;
  };
  const scan = (now: Date = new Date()) =>
    app.get(AttendanceService).runAttendanceScan(now);
  const newClass = async (extra: Json = {}) =>
    String(
      (
        await m('ClassEntity').create({
          name: 'Toán 9A',
          status: 'active',
          teacherId: id.gv,
          studentIds: [id.an, id.binh],
          enrollments: [id.an, id.binh].map((studentId) => ({
            studentId,
            enrolledAt: new Date('2026-01-01'),
            enrolledAtSource: 'exact',
          })),
          ...extra,
        })
      )._id,
    );
  /** Buổi dài 90 phút, kết thúc lúc `end`. */
  const session = async (end: number, extra: Json = {}) =>
    String(
      (
        await m('Session').create({
          classId: toan,
          teacherId: id.gv,
          startTime: new Date(end - 90 * MIN),
          endTime: new Date(end),
          status: 'approved',
          type: 'makeup',
          ...extra,
        })
      )._id,
    );
  const mark = (sessionId: string, studentId: string, status = 'present') =>
    m('Attendance').create({ sessionId, studentId, status, source: 'manual' });
  const notes = (who: string): Promise<Json[]> =>
    m('Notification').find({ userId: id[who] }).sort({ _id: 1 }).lean();
  const remind = (now: Date) =>
    app.get(AttendanceService).remindTeachers(now);
  const reminders = async (who = 'gv') =>
    (await notes(who)).filter((n) => n.dedupeKey.startsWith('attendance:remind:'));

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.DISABLE_CRON = 'true';
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    await Promise.all([m('Notification').init(), m('Attendance').init(), m('User').init()]);
    const passwordHash = bcrypt.hashSync('Test123!', 4);
    for (const [name, role] of [
      ['admin', 'admin'],
      ['gv', 'teacher'],
      ['thay', 'teacher'],
      ['an', 'student'],
      ['binh', 'student'],
      ['ph', 'parent'],
    ]) {
      const email = `${name}@att02.test`;
      const user = await m('User').create({
        name,
        email,
        role,
        status: 'active',
        passwordHash,
        ...(name === 'ph' ? { childrenIds: [id.an] } : {}),
      });
      id[name] = String(user._id);
      token[name] = (
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email, password: 'Test123!' })
      ).body.accessToken;
    }
  });
  beforeEach(async () => {
    await Promise.all(
      ['Session', 'Attendance', 'Notification', 'ClassEntity', 'LeaveRequest'].map((n) =>
        m(n).deleteMany({}),
      ),
    );
    toan = await newClass();
  });
  afterEach(() => {
    for (const key of [
      'REMIND_MINUTES',
      'FIRST_WINDOW_MINUTES',
      'REOPEN_BEFORE_END_MINUTES',
      'CLOSE_AFTER_END_MINUTES',
    ]) {
      delete process.env[`ATTENDANCE_${key}`];
    }
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('khoá điểm danh mới tính vắng', () => {
    /** Số lượt vắng mà từng API đang tính, sau khi Bình đã có mặt, An chưa điểm danh. */
    const absences = async (sid: string) => {
      const day = vnDateKey((await m('Session').findById(sid).lean<Json>()).startTime);
      const absent = (rows: Json[]) => rows.filter((r) => r.status === 'absent').length;
      const [item] = (await get('admin', `/attendance/class-summary?classId=${toan}`)).items;
      const [alert] = (await get('admin', `/attendance/alerts?classId=${toan}`)).items;
      return {
        session: absent(await get('ph', `/attendance/session/${sid}`)),
        list: absent(await get('ph', `/attendance?studentId=${id.an}`)),
        byDate: absent(
          await get('gv', `/attendance/by-class-date?classId=${toan}&date=${day}`),
        ),
        roster: absent((await get('gv', `/attendance/session/${sid}/students`)).students),
        statistics: (await get('ph', `/attendance/statistics?studentId=${id.an}`)).absent,
        streak: (await get('ph', `/attendance/streak?studentId=${id.an}`)).totalSessions,
        summary: item.absent,
        alerts: alert ? alert.absent : 0,
      };
    };
    const all = (n: number) => ({
      session: n,
      list: n,
      byDate: n,
      roster: n,
      statistics: n,
      streak: n,
      summary: n,
      alerts: n,
    });

    it('chưa khoá: không nơi nào tính vắng, không ghi, không báo; em đã điểm danh vẫn được tính', async () => {
      const sid = await session(Date.now() - 28 * MIN);
      await mark(sid, id.binh);
      expect(await absences(sid)).toEqual(all(0));
      const [item] = (await get('admin', `/attendance/class-summary?classId=${toan}`)).items;
      expect(item).toMatchObject({ present: 1, total: 1, rate: 100 });
      await scan();
      expect(await m('Attendance').countDocuments({ sessionId: sid })).toBe(1);
      expect(await notes('ph')).toEqual([]);
    });

    it('khoá rồi: mọi nơi tính vắng như nhau, kể cả trước lượt quét', async () => {
      const old = await session(Date.now() - 5 * 24 * 60 * MIN);
      await mark(old, id.an, 'absent');
      await mark(old, id.binh);
      const sid = await session(Date.now() - 31 * MIN);
      await mark(sid, id.binh);
      expect(await absences(sid)).toEqual({
        ...all(2),
        session: 1,
        byDate: 1,
        roster: 1,
      });
      // Buổi cũ cộng buổi còn trong khoảng chờ thì chưa đủ 2 buổi để cảnh báo.
      await m('Session').updateOne(
        { _id: sid },
        { endTime: new Date(Date.now() - 28 * MIN) },
      );
      expect((await get('admin', `/attendance/alerts?classId=${toan}`)).total).toBe(0);
    });

    it('quét: ghi và báo phụ huynh đúng một lần, ngay lượt đầu sau khi hết chờ', async () => {
      const end = Date.now() - 200 * MIN;
      const sid = await session(end);
      await mark(sid, id.binh);
      const at = (minutes: number) => new Date(end + minutes * MIN);
      for (const minutes of [0, 15, 29]) await scan(at(minutes));
      expect(await m('Attendance').countDocuments({ sessionId: sid })).toBe(1);
      expect(await notes('ph')).toEqual([]);
      for (const minutes of [30, 45, 89]) await scan(at(minutes));
      expect(
        await m('Attendance').findOne({ sessionId: sid, studentId: id.an }).lean(),
      ).toMatchObject({ status: 'absent', source: 'auto' });
      expect((await notes('ph')).map((n) => n.title)).toEqual(['⚠️ Cảnh báo vắng học']);
    });

    it('danh sách điểm danh trả lúc bắt đầu tính vắng; buổi chờ duyệt thì null', async () => {
      const end = Date.now() - 10 * MIN;
      const open = await session(end);
      expect(
        (await get('gv', `/attendance/session/${open}/students`)).autoAbsentAt,
      ).toBe(new Date(end + 30 * MIN).toISOString());
      const waiting = await session(end - 24 * 60 * MIN, { status: 'pending' });
      expect(
        (await get('gv', `/attendance/session/${waiting}/students`)).autoAbsentAt,
      ).toBeNull();
    });
  });

  describe('nhắc giáo viên', () => {
    // Thứ hai 04/01/2027, 19:30 giờ VN.
    const END = Date.parse('2027-01-04T12:30:00Z');
    const at = (minutes: number) => new Date(END + minutes * MIN);
    const weekly = { dayOfWeek: 1, startTime: '18:00', endTime: '19:30', room: 'P1' };

    it('nhắc hai lần: 45 phút sau khi vào học và lúc mở lại, mỗi lúc một lần', async () => {
      await session(END);
      for (const minutes of [-90, -46]) await remind(at(minutes));
      expect(await reminders()).toEqual([]);
      for (const minutes of [-45, -40, -31]) await remind(at(minutes));
      const [first, ...extra] = await reminders();
      expect(extra).toEqual([]);
      expect(first.body).toBe(
        'Buổi 18:00 - 19:30 ngày 04/01/2027 còn 2 em chưa điểm danh. Điểm danh đóng lúc 19:00, mở lại lúc 19:15.',
      );
      await remind(at(-30)); // 19:00, đã đóng
      await remind(at(-16));
      expect(await reminders()).toHaveLength(1);
      for (const minutes of [-15, 0, 29, 30, 45]) await remind(at(minutes));
      const [, note, ...more] = await reminders();
      expect(more).toEqual([]);
      expect(note).toMatchObject({
        type: 'reminder',
        title: 'Chưa điểm danh xong lớp Toán 9A',
        body: 'Buổi 18:00 - 19:30 ngày 04/01/2027 còn 2 em chưa điểm danh. Điểm danh khoá lúc 20:00, sau đó hệ thống tự ghi vắng những em này.',
        link: `/(tabs)/schedule?classId=${toan}&date=2027-01-04&startTime=18%3A00`,
      });
      for (const who of ['admin', 'ph', 'an', 'thay']) {
        expect(await reminders(who)).toEqual([]);
      }
      expect(pushTextFor(note)).toEqual({
        title: 'Nhắc điểm danh',
        body: 'Có buổi học chưa điểm danh xong. Mở ứng dụng để điểm danh.',
      });
    });

    it('điểm danh một phần vẫn nhắc; đủ rồi, đã huỷ, chờ duyệt, lớp không có em nào thì không', async () => {
      const part = await session(END);
      await mark(part, id.an);
      await remind(at(15));
      expect((await reminders())[0].body).toContain('còn 1 em chưa điểm danh');
      await m('Notification').deleteMany({});

      await mark(part, id.binh);
      await session(END, { status: 'cancelled' });
      await session(END, { status: 'pending' });
      const empty = await newClass({ studentIds: [], enrollments: [] });
      await session(END, { classId: empty });
      await remind(at(15));
      expect(await reminders()).toEqual([]);
    });

    it('có GV dạy thay thì nhắc người dạy thay', async () => {
      await session(END, { teacherId: id.thay });
      await remind(at(15));
      expect(await reminders('thay')).toHaveLength(1);
      expect(await reminders('gv')).toEqual([]);
    });

    it('lần đầu chạy: buổi cũ không bị nhắc dồn', async () => {
      for (const hours of [1, 2, 3, 24, 48, 24 * 20]) {
        await session(END - hours * 60 * MIN);
      }
      await newClass({
        name: 'Lý',
        schedule: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
          ...weekly,
          dayOfWeek,
          startTime: '08:00',
          endTime: '09:30',
        })),
      });
      for (const minutes of [-15, 0, 15]) await remind(at(minutes));
      expect(await reminders()).toEqual([]);
    });

    it('ô lịch tuần chưa có bản ghi buổi: vẫn nhắc, không nói tự ghi vắng; có bản ghi sau đó không nhắc lại', async () => {
      await m('ClassEntity').updateOne({ _id: toan }, { schedule: [weekly] });
      await remind(at(15));
      const [note] = await reminders();
      expect(note.body).toBe(
        'Buổi 18:00 - 19:30 ngày 04/01/2027 còn 2 em chưa điểm danh. Điểm danh khoá lúc 20:00.',
      );
      expect(await m('Session').countDocuments()).toBe(0);
      const sid = await session(END, { type: 'regular' });
      await mark(sid, id.an);
      await remind(at(20));
      expect(await reminders()).toHaveLength(1);
    });

    it('em có đơn đã duyệt không tính là thiếu, cả khi buổi chưa có bản ghi', async () => {
      await m('ClassEntity').updateOne({ _id: toan }, { schedule: [weekly] });
      const leave = (studentId: string, status: string) =>
        m('LeaveRequest').collection.insertOne({
          studentId: new Types.ObjectId(studentId),
          classId: new Types.ObjectId(toan),
          status,
          reason: 'sick',
          lessons: [
            {
              startTime: new Date(END - 90 * MIN),
              endTime: new Date(END),
              lessonKey: `${toan}|2027-01-04|18:00`,
              sessionId: null,
            },
          ],
          createdAt: new Date(END - 24 * 60 * MIN),
        } as never);
      await leave(id.an, 'approved');
      await leave(id.binh, 'pending');
      await remind(at(15));
      expect((await reminders())[0].body).toContain('còn 1 em chưa điểm danh');

      await m('Notification').deleteMany({});
      await m('LeaveRequest').updateMany({}, { status: 'approved' });
      await remind(at(20));
      await session(END, { type: 'regular' });
      await remind(at(25));
      expect(await reminders()).toEqual([]);
    });

    it('ca ngắn, hai lượt liền một mạch: chỉ nhắc một lần', async () => {
      await session(END, { startTime: at(-60) });
      for (let minutes = -60; minutes <= 40; minutes += 5) await remind(at(minutes));
      expect((await reminders()).map((n) => n.body)).toEqual([
        'Buổi 18:30 - 19:30 ngày 04/01/2027 còn 2 em chưa điểm danh. Điểm danh khoá lúc 20:00, sau đó hệ thống tự ghi vắng những em này.',
      ]);
    });

    it('buổi dời sang giờ khác sau khi đã nhắc: nhắc lại theo giờ mới', async () => {
      const sid = await session(END);
      await remind(at(-45));
      await m('Session').updateOne(
        { _id: sid },
        { startTime: at(24 * 60 - 90), endTime: at(24 * 60) },
      );
      await remind(at(0));
      expect(await reminders()).toHaveLength(1);
      await remind(at(24 * 60 - 45));
      expect(await reminders()).toHaveLength(2);
    });

    it('buổi kết thúc sát nửa đêm: nhắc sau nửa đêm vẫn đúng ngày học', async () => {
      const late = Date.parse('2027-01-04T16:55:00Z'); // 23:55
      await session(late);
      await remind(new Date(late + 15 * MIN));
      expect((await reminders())[0].body).toBe(
        'Buổi 22:25 - 23:55 ngày 04/01/2027 còn 2 em chưa điểm danh. Điểm danh khoá lúc 00:25, sau đó hệ thống tự ghi vắng những em này.',
      );
    });
  });

  it('GET /attendance/rules: admin và GV đọc được; đổi bằng biến môi trường, sai thì dùng mặc định', async () => {
    const defaults = {
      firstWindowMinutes: 60,
      reopenBeforeEndMinutes: 15,
      closeAfterEndMinutes: 30,
      remindMinutes: 45,
      graceMinutes: 30,
      editDays: 0,
    };
    for (const who of ['admin', 'gv']) {
      expect(await get(who, '/attendance/rules')).toEqual(defaults);
    }
    for (const who of ['ph', 'an']) {
      await request(app.getHttpServer())
        .get('/attendance/rules')
        .auth(token[who], { type: 'bearer' })
        .expect(403);
    }
    process.env.ATTENDANCE_CLOSE_AFTER_END_MINUTES = '20';
    process.env.ATTENDANCE_REMIND_MINUTES = '-5';
    process.env.ATTENDANCE_FIRST_WINDOW_MINUTES = 'bảy';
    expect(await get('gv', '/attendance/rules')).toEqual({
      ...defaults,
      closeAfterEndMinutes: 20,
      graceMinutes: 20,
    });
  });
});
