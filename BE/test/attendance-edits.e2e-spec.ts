import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AttendanceService } from '../src/attendance/attendance.service';
import { AppValidationPipe } from '../src/common/validation';
import {
  addDaysToDateKey,
  vnDateKey,
  vnDateTime,
  vnDayOfWeek,
} from '../src/utils/vn-time';

type Json = any;
const MIN = 60_000;
const REASON = 'Lý do riêng chỉ admin xem';
const TODAY = vnDateKey(new Date());
const daysAgo = (n: number) => addDaysToDateKey(TODAY, -n);

/** ATT-02 phần 2: khoá sau 7 ngày, lý do bắt buộc với admin, lịch sử sửa. */
describe('ATT-02: khoá sửa, lý do và lịch sử điểm danh (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const id: Record<string, string> = {};
  const token: Record<string, string> = {};
  let toan: string;

  const m = (name: string) => app.get<Model<any>>(getModelToken(name));
  const send = (
    who: string,
    method: 'get' | 'post' | 'patch',
    path: string,
    body?: object,
  ) => {
    const agent = request(app.getHttpServer());
    return agent[method](`/attendance${path}`)
      .auth(token[who], { type: 'bearer' })
      .send(body);
  };
  const read = async (who: string, path: string): Promise<Json> => {
    const res = await send(who, 'get', path);
    expect(res.status).toBe(200);
    return res.body;
  };
  /** Buổi 90 phút bắt đầu 08:00 giờ VN của một ngày. */
  const session = async (dateKey: string, extra: Json = {}) => {
    const startTime = vnDateTime(dateKey, '08:00');
    return String(
      (
        await m('Session').create({
          classId: toan,
          teacherId: id.gv,
          startTime,
          endTime: new Date(+startTime + 90 * MIN),
          status: 'approved',
          type: 'makeup',
          ...extra,
        })
      )._id,
    );
  };
  /** Buổi vừa xong 30 phút trước, còn trong khoảng chờ. */
  const freshSession = () =>
    session(TODAY, {
      startTime: new Date(Date.now() - 120 * MIN),
      endTime: new Date(Date.now() - 30 * MIN),
    });
  const mark = (who: string, sessionId: string, status: string, extra = {}) =>
    send(who, 'post', '', { sessionId, studentId: id.an, status, ...extra });
  const stored = (sessionId: string, status: string, studentId = id.an) =>
    m('Attendance').create({ sessionId, studentId, status, source: 'manual' });
  const statusOf = async (sessionId: string) =>
    (await m('Attendance').findOne({ sessionId, studentId: id.an }).lean<Json>())
      ?.status;
  const history = (sessionId: string): Promise<Json[]> =>
    read('admin', `/history?sessionId=${sessionId}&studentId=${id.an}`);
  const steps = async (sessionId: string) =>
    (await history(sessionId)).map((h) => [h.from, h.to, h.source]);
  const expectError = (res: request.Response, status: number, code: string) =>
    expect([res.status, res.body.code]).toEqual([status, code]);
  const leave = async (sessionId: string, status = 'approved') => {
    const s = await m('Session').findById(sessionId).lean<Json>();
    return m('LeaveRequest').create({
      studentId: id.an,
      classId: toan,
      senderId: id.ph,
      lessons: [
        {
          startTime: s.startTime,
          endTime: s.endTime,
          lessonKey: sessionId,
          sessionId,
        },
      ],
      reason: 'sick',
      status,
      reviewedAt: new Date(),
    });
  };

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
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();
    await Promise.all(
      ['Attendance', 'User', 'Session'].map((n) => m(n).init()),
    );
    const passwordHash = bcrypt.hashSync('Test123!', 4);
    for (const [name, role] of [
      ['admin', 'admin'],
      ['gv', 'teacher'],
      ['an', 'student'],
      ['binh', 'student'],
      ['ph', 'parent'],
    ]) {
      const email = `${name}@att02b.test`;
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
  }, 60000);
  beforeEach(async () => {
    await Promise.all(
      ['Session', 'Attendance', 'Notification', 'ClassEntity', 'LeaveRequest'].map(
        (n) => m(n).deleteMany({}),
      ),
    );
    toan = String(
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
        })
      )._id,
    );
  });
  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  describe('khoá sau 7 ngày', () => {
    it('ngày thứ 7 sau ngày học giáo viên còn sửa được, ngày thứ 8 thì khoá', async () => {
      const open = await session(daysAgo(7));
      const locked = await session(daysAgo(8));
      for (const sid of [open, locked]) await stored(sid, 'absent');
      expect((await mark('gv', open, 'present')).status).toBe(201);

      const res = await mark('gv', locked, 'present');
      expectError(res, 403, 'ATTENDANCE_LOCKED');
      expect(res.body.lockedAt).toBe(vnDateTime(TODAY).toISOString());
      expect(await statusOf(locked)).toBe('absent');
      expect(await history(locked)).toEqual([]);

      const view = (who: string, sid: string) =>
        read(who, `/session/${sid}/students`);
      expect(await view('gv', locked)).toMatchObject({
        locked: true,
        lockedAt: vnDateTime(TODAY).toISOString(),
      });
      expect(await view('admin', locked)).toMatchObject({ locked: false });
      expect(await view('gv', open)).toMatchObject({
        locked: false,
        lockedAt: vnDateTime(addDaysToDateKey(TODAY, 1)).toISOString(),
      });
    });

    it('PATCH cũng khoá, kể cả chỉ sửa ghi chú; gửi lại y nguyên thì không báo lỗi, không ghi gì', async () => {
      const sid = await session(daysAgo(9));
      const before = (await stored(sid, 'late')).toObject() as Json;
      const path = `/${String(before._id)}`;
      expectError(
        await send('gv', 'patch', path, { status: 'present' }),
        403,
        'ATTENDANCE_LOCKED',
      );
      expectError(
        await send('gv', 'patch', path, { note: 'Ghi chú mới' }),
        403,
        'ATTENDANCE_LOCKED',
      );
      expect((await mark('gv', sid, 'late')).body.status).toBe('late');
      const after = await m('Attendance').findById(before._id).lean<Json>();
      expect(after.updatedAt).toEqual(before.updatedAt);
      expect(after.markedBy).toBeUndefined();
      expect(
        (await send('admin', 'patch', path, { note: 'Ghi chú mới' })).status,
      ).toBe(200);
    });

    it('điểm danh lần đầu cũng khoá, và không tạo buổi cho ô lịch tuần cũ', async () => {
      expectError(
        await mark('gv', await session(daysAgo(10)), 'present'),
        403,
        'ATTENDANCE_LOCKED',
      );
      const date = daysAgo(12);
      await m('ClassEntity').updateOne(
        { _id: toan },
        {
          schedule: [
            { dayOfWeek: vnDayOfWeek(date), startTime: '18:00', endTime: '19:30' },
          ],
        },
      );
      const count = await m('Session').countDocuments();
      const body = {
        classId: toan,
        date,
        startTime: '18:00',
        records: [{ studentId: id.an, status: 'present' }],
      };
      expectError(
        await send('gv', 'post', '/timetable', body),
        403,
        'ATTENDANCE_LOCKED',
      );
      expect(await m('Session').countDocuments()).toBe(count);

      // Admin điểm danh ô chưa từng có bản ghi: không nơi nào đang tính vắng nên không cần lý do.
      const res = await send('admin', 'post', '/timetable', body);
      expect(res.status).toBe(201);
      expect(await history(res.body.sessionId)).toEqual([]);
      // App của giáo viên gửi lại đúng như đã lưu thì vẫn nhận.
      expect((await send('gv', 'post', '/timetable', body)).status).toBe(201);
      expectError(
        await send('gv', 'post', '/timetable', {
          ...body,
          records: [{ studentId: id.an, status: 'late' }],
        }),
        403,
        'ATTENDANCE_LOCKED',
      );
    });

    it('duyệt đơn nghỉ cho buổi đã khoá vẫn thành có phép, có dòng lịch sử của hệ thống', async () => {
      const sid = await session(daysAgo(9));
      await stored(sid, 'absent');
      const doc = await leave(sid);
      const apply = () =>
        app.get(AttendanceService).applyApprovedLeave(doc.toObject());
      await apply();
      await apply();
      expect(await statusOf(sid)).toBe('excused');
      expect(await history(sid)).toEqual([
        {
          from: 'absent',
          to: 'excused',
          at: expect.any(String),
          by: null,
          reason: null,
          source: 'leave',
        },
      ]);
    });
  });

  describe('lý do và lịch sử', () => {
    it('admin đổi trạng thái đã có: thiếu lý do thì 400 và chưa ghi gì, có lý do thì lưu lịch sử', async () => {
      const sid = await session(daysAgo(20));
      await stored(sid, 'absent');
      expectError(
        await mark('admin', sid, 'present'),
        400,
        'ATTENDANCE_REASON_REQUIRED',
      );
      expectError(
        await mark('admin', sid, 'present', { reason: '   ' }),
        400,
        'ATTENDANCE_REASON_REQUIRED',
      );
      expectError(
        await mark('admin', sid, 'present', { reason: ' abcd ' }),
        400,
        'VALIDATION_FAILED',
      );
      expect(await statusOf(sid)).toBe('absent');

      const res = await mark('admin', sid, 'present', { reason: `  $${REASON} ` });
      expect(res.status).toBe(201);
      expect(await history(sid)).toEqual([
        {
          from: 'absent',
          to: 'present',
          at: expect.any(String),
          by: { _id: id.admin, name: 'admin' },
          reason: `$${REASON}`,
          source: 'manual',
        },
      ]);
      // Gửi lại đúng trạng thái đang có: không cần lý do, không thêm dòng.
      expect((await mark('admin', sid, 'present')).status).toBe(201);
      expect(await history(sid)).toHaveLength(1);
      // PATCH theo cùng quy tắc.
      const path = `/${res.body._id}`;
      expectError(
        await send('admin', 'patch', path, { status: 'late' }),
        400,
        'ATTENDANCE_REASON_REQUIRED',
      );
      await send('admin', 'patch', path, { status: 'late', reason: REASON });
      expect(await steps(sid)).toEqual([
        ['absent', 'present', 'manual'],
        ['present', 'late', 'manual'],
      ]);
    });

    it('em đang bị tính vắng tạm: admin cần lý do, lịch sử bắt đầu từ vắng', async () => {
      const sid = await session(daysAgo(2));
      expect(await history(sid)).toEqual([]);
      expectError(
        await mark('admin', sid, 'present'),
        400,
        'ATTENDANCE_REASON_REQUIRED',
      );
      const res = await mark('admin', sid, 'present', { reason: REASON });
      expect(res.status).toBe(201);
      expect(Types.ObjectId.isValid(res.body._id)).toBe(true);
      expect(await steps(sid)).toEqual([['absent', 'present', 'manual']]);
      const saved = await m('Attendance').findById(res.body._id).lean<Json>();
      expect(saved).toMatchObject({ source: 'manual', __v: 0 });
      expect(saved.createdAt).toBeInstanceOf(Date);
    });

    it('điểm danh lần đầu trong khoảng chờ: không cần lý do, không tính là sửa', async () => {
      const sid = await freshSession();
      expect((await mark('admin', sid, 'late')).status).toBe(201);
      expect(await history(sid)).toEqual([]);
    });

    it('giáo viên sửa trong hạn: không bắt buộc lý do, vẫn có lịch sử', async () => {
      const sid = await session(daysAgo(1));
      await stored(sid, 'present');
      expect((await mark('gv', sid, 'late')).status).toBe(201);
      expect(await history(sid)).toMatchObject([
        { from: 'present', to: 'late', reason: null, by: { _id: id.gv } },
      ]);
    });

    it('nhiều người sửa cùng lúc: một bản ghi, không mất dòng lịch sử, các dòng nối tiếp nhau', async () => {
      const sid = await session(daysAgo(1));
      const wanted = ['present', 'late', 'absent', 'present', 'late'];
      await Promise.all(
        wanted.map((status, i) =>
          mark(i % 2 ? 'gv' : 'admin', sid, status, { reason: REASON }).expect(201),
        ),
      );
      expect(await m('Attendance').countDocuments({ sessionId: sid })).toBe(1);
      const lines = await history(sid);
      let current = 'absent';
      for (const line of lines) {
        expect(line.from).toBe(current);
        expect(line.to).not.toBe(line.from);
        current = line.to;
      }
      expect(current).toBe(await statusOf(sid));
    });

    it('hệ thống ghi vắng đúng lúc admin bấm lưu: dòng lịch sử bắt đầu từ vắng', async () => {
      const sid = await freshSession();
      const records = m('Attendance');
      const real = records.bulkWrite.bind(records) as Json;
      const spy = jest
        .spyOn(records, 'bulkWrite')
        .mockImplementationOnce((async (...args: Json[]) => {
          await stored(sid, 'absent');
          return real(...args);
        }) as Json);
      await mark('admin', sid, 'present').expect(201);
      spy.mockRestore();
      expect(await steps(sid)).toEqual([['absent', 'present', 'manual']]);
    });
  });

  describe('có phép chỉ từ đơn đã duyệt', () => {
    it.each(['admin', 'gv'])('%s không tự chọn được Có phép', async (who) => {
      const sid = await session(daysAgo(1));
      const extra = { reason: REASON };
      expectError(
        await mark(who, sid, 'excused', extra),
        400,
        'ATTENDANCE_EXCUSED_BY_LEAVE_ONLY',
      );
      await leave(sid, 'pending');
      expectError(
        await mark(who, sid, 'excused', extra),
        400,
        'ATTENDANCE_EXCUSED_BY_LEAVE_ONLY',
      );
      expect(await m('Attendance').countDocuments()).toBe(0);
      await m('LeaveRequest').updateMany({}, { status: 'approved' });
      // Có đơn duyệt: bấm Có phép hay Vắng đều thành có phép, không phải là một lần sửa.
      for (const status of ['excused', 'absent']) {
        const res = await mark(who, sid, status);
        expect([res.status, res.body.status]).toEqual([201, 'excused']);
      }
      expect(await history(sid)).toEqual([]);
    });

    it('em đã có phép từ trước, không còn đơn: gửi lại Có phép vẫn được', async () => {
      const sid = await session(daysAgo(1));
      await stored(sid, 'excused');
      expect((await mark('gv', sid, 'excused')).status).toBe(201);
    });

    it('một em sai thì từ chối cả lượt; ô lịch chưa có buổi thì không tạo buổi', async () => {
      const date = daysAgo(1);
      await m('ClassEntity').updateOne(
        { _id: toan },
        {
          schedule: [
            { dayOfWeek: vnDayOfWeek(date), startTime: '18:00', endTime: '19:30' },
          ],
        },
      );
      const body = {
        classId: toan,
        date,
        startTime: '18:00',
        records: [
          { studentId: id.binh, status: 'present' },
          { studentId: id.an, status: 'excused' },
        ],
      };
      expectError(
        await send('gv', 'post', '/timetable', body),
        400,
        'ATTENDANCE_EXCUSED_BY_LEAVE_ONLY',
      );
      expect(await m('Session').countDocuments()).toBe(0);
      expect(await m('Attendance').countDocuments()).toBe(0);

      // Đơn duyệt cho ô lịch tuần chưa có bản ghi buổi.
      const startTime = vnDateTime(date, '18:00');
      await m('LeaveRequest').create({
        studentId: id.an,
        classId: toan,
        senderId: id.ph,
        lessons: [
          {
            startTime,
            endTime: vnDateTime(date, '19:30'),
            lessonKey: `${toan}|${date}|18:00`,
            sessionId: null,
          },
        ],
        reason: 'sick',
        status: 'approved',
      });
      const res = await send('gv', 'post', '/timetable', body);
      expect(res.status).toBe(201);
      expect(await statusOf(res.body.sessionId)).toBe('excused');
    });
  });

  it('chỉ admin xem được lịch sử và số lần sửa; không API nào khác, thông báo nào có lý do', async () => {
    const sid = await session(daysAgo(1));
    await m('Notification').create({
      userId: id.ph,
      title: 'Báo vắng',
      body: 'Báo vắng',
      type: 'warning',
      dedupeKey: `attendance:absent:${sid}:${id.an}`,
    });
    await stored(sid, 'absent');
    const marked = await mark('admin', sid, 'present', { reason: REASON });
    const day = vnDateKey(new Date(Date.now() - 24 * 60 * MIN));
    const byDate = `/by-class-date?classId=${toan}&date=${day}`;

    const rows: Json[] = await read('admin', byDate);
    const row = (studentId: string) =>
      rows.find((r) => r.studentId._id === studentId);
    expect(row(id.an)).toMatchObject({
      editCount: 1,
      sessionId: sid,
      status: 'present',
      studentId: { name: 'an' },
    });
    expect(row(id.binh)).toMatchObject({ editCount: 0, virtual: true });

    for (const who of ['gv', 'an', 'ph']) {
      const res = await send(
        who,
        'get',
        `/history?sessionId=${sid}&studentId=${id.an}`,
      );
      expect(res.status).toBe(403);
    }
    const views = [
      marked.body,
      rows,
      await read('gv', byDate),
      await read('admin', `/session/${sid}/students`),
      await read('gv', `/session/${sid}/students`),
      ...(await Promise.all(
        ['gv', 'an', 'ph'].flatMap((who) => [
          read(who, `/session/${sid}`),
          read(who, `?studentId=${id.an}`),
          read(who, `/statistics?studentId=${id.an}`),
        ]),
      )),
      await m('Notification').find().lean(),
    ];
    expect(await m('Notification').countDocuments({ title: 'Đính chính điểm danh' })).toBe(1);
    for (const view of views) {
      const text = JSON.stringify(view);
      expect(text).not.toContain(REASON);
      expect(text).not.toContain('"history"');
    }
    expect(JSON.stringify(views[2])).not.toContain('editCount');
    for (const bad of ['sessionId=abc&studentId=abc', '']) {
      expect((await send('admin', 'get', `/history?${bad}`)).status).toBe(404);
    }
  });
});
