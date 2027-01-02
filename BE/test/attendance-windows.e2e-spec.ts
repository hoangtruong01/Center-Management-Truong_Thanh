/**
 * ATT-06: giờ điểm danh của giáo viên qua mọi đường ghi. Buổi 18:00 đến 20:00 thứ hai 04/01/2027;
 * đồng hồ được đặt tới từng mốc.
 */
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AttendanceService } from '../src/attendance/attendance.service';
import { AppValidationPipe } from '../src/common/validation';
import { MaintenanceService } from '../src/maintenance/maintenance.service';
import { setMaintenancePeriods } from '../src/maintenance/maintenance-periods';
import { vnDateTime } from '../src/utils/vn-time';

type Json = any;
const DAY = '2027-01-04';
const at = (time: string, day = DAY) => vnDateTime(day, time);
const iso = (time: string, day = DAY) => at(time, day).toISOString();
const WEEKLY = { dayOfWeek: 1, startTime: '18:00', endTime: '20:00' };

describe('ATT-06: giờ điểm danh của giáo viên (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const id: Record<string, string> = {};
  let toan: string;

  const m = (name: string) => app.get<Model<any>>(getModelToken(name));
  /** Chỉ đặt giờ, mọi timer vẫn chạy thật. */
  const clock = (time: string, day = DAY) =>
    jest.useFakeTimers({
      now: at(time, day),
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
  const send = async (
    who: string,
    method: 'get' | 'post' | 'patch',
    path: string,
    body?: object,
  ): Promise<{ status: number; body: Json }> => {
    const agent = request(app.getHttpServer());
    const key = jwt.sign({ sub: id[who] }, 'test-secret', { expiresIn: '1h' });
    return agent[method](`/attendance${path}`)
      .auth(key, { type: 'bearer' })
      .send(body);
  };
  const session = async (extra: Json = {}) =>
    String(
      (
        await m('Session').create({
          classId: toan,
          teacherId: id.gv,
          startTime: at('18:00'),
          endTime: at('20:00'),
          status: 'approved',
          type: 'regular',
          ...extra,
        })
      )._id,
    );
  const mark = (who: string, sessionId: string, status: string, extra = {}) =>
    send(who, 'post', '', { sessionId, studentId: id.an, status, ...extra });
  const timetable = (who: string, status: string, startTime = '18:00') =>
    send(who, 'post', '/timetable', {
      classId: toan,
      date: DAY,
      startTime,
      records: [{ studentId: id.an, status }],
    });
  const marking = (who: string, query = '') =>
    send(
      who,
      'get',
      `/marking?classId=${toan}&date=${DAY}&startTime=18:00${query}`,
    );
  const roster = async (who: string, sessionId: string): Promise<Json> =>
    (await send(who, 'get', `/session/${sessionId}/students`)).body;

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
    for (const [name, role] of [
      ['admin', 'admin'],
      ['gv', 'teacher'],
      ['thay', 'teacher'],
      ['khac', 'teacher'],
      ['an', 'student'],
      ['binh', 'student'],
    ]) {
      const user = await m('User').create({
        name,
        email: `${name}@att06.test`,
        role,
        status: 'active',
        passwordHash: 'x',
      });
      id[name] = String(user._id);
    }
  }, 60000);
  beforeEach(async () => {
    await Promise.all(
      ['Session', 'Attendance', 'Notification', 'ClassEntity'].map((n) =>
        m(n).deleteMany({}),
      ),
    );
    toan = String(
      (
        await m('ClassEntity').create({
          name: 'Toán 9A',
          status: 'active',
          teacherId: id.gv,
          studentIds: [id.an, id.binh],
          schedule: [WEEKLY],
          enrollments: [id.an, id.binh].map((studentId) => ({
            studentId,
            enrolledAt: new Date('2026-01-01'),
            enrolledAtSource: 'exact',
          })),
        })
      )._id,
    );
  });
  afterEach(() => {
    jest.useRealTimers();
    setMaintenancePeriods([]);
  });
  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  it.each([
    ['17:59', 'not_open', '18:00'],
    ['18:00', 'open', null],
    ['18:59', 'open', null],
    ['19:00', 'paused', '19:45'],
    ['19:44', 'paused', '19:45'],
    ['19:45', 'open', null],
    ['20:29', 'open', null],
    ['20:30', 'locked', null],
  ])(
    'lúc %s: %s, giống nhau ở mọi đường đọc và ghi',
    async (now, state, next) => {
      const sid = await session();
      const saved = await m('Attendance').create({
        sessionId: sid,
        studentId: id.an,
        status: 'present',
        source: 'manual',
      });
      clock(now);
      const nextOpenAt = next && iso(next);
      const view = {
        state,
        windows: [
          { opensAt: iso('18:00'), closesAt: iso('19:00') },
          { opensAt: iso('19:45'), closesAt: iso('20:30') },
        ],
        nextOpenAt,
      };
      expect(await roster('gv', sid)).toMatchObject({
        marking: view,
        locked: state === 'locked',
        lockedAt: iso('20:30'),
        autoAbsentAt: iso('20:30'),
      });
      expect(await roster('admin', sid)).toMatchObject({
        marking: view,
        locked: false,
      });
      expect((await marking('gv')).body).toEqual({
        sessionId: sid,
        marking: view,
      });

      const path = `/${String(saved._id)}`;
      const writes = [
        () => mark('gv', sid, 'late'),
        () => timetable('gv', 'absent'),
        () => send('gv', 'patch', path, { status: 'present' }),
        () => send('gv', 'patch', path, { note: `Lúc ${now}` }),
      ];
      for (const [i, write] of writes.entries()) {
        // Ngoài lượt, gửi 'present' là y như đã có nên không phải là sửa.
        if (state !== 'open' && i === 2) continue;
        const res = await write();
        if (state === 'open') {
          expect([200, 201]).toContain(res.status);
        } else {
          expect(res.status).toBe(409);
          expect(res.body).toMatchObject({
            code: 'ATTENDANCE_CLOSED',
            state,
            nextOpenAt,
            lockedAt: iso('20:30'),
            message: expect.stringContaining(next ?? '20:30'),
          });
        }
      }
      if (state !== 'open') {
        const after = await m('Attendance').findById(saved._id).lean<Json>();
        expect([after.status, after.note, after.updatedAt]).toEqual([
          'present',
          undefined,
          saved.updatedAt,
        ]);
        // App gửi lại đúng kết quả đã lưu.
        expect((await mark('gv', sid, 'present')).status).toBe(201);
      }
      expect(
        (await send('admin', 'patch', path, { note: 'Admin ghi' })).status,
      ).toBe(200);
      expect(
        (await mark('admin', sid, 'late', { reason: 'Giáo viên báo lại' }))
          .status,
      ).toBe(201);
    },
  );

  it('lượt 2 sửa kết quả lượt 1: một bản ghi; em chưa điểm danh bị ghi vắng khi khoá', async () => {
    const sid = await session();
    clock('18:05');
    expect((await mark('gv', sid, 'absent')).status).toBe(201);
    clock('19:50');
    expect((await mark('gv', sid, 'late')).status).toBe(201);
    const service = app.get(AttendanceService);
    await service.runAttendanceScan(at('20:29'));
    expect(await m('Attendance').countDocuments()).toBe(1);
    await service.runAttendanceScan(at('20:30'));
    const rows = await m('Attendance').find({ sessionId: sid }).lean<Json[]>();
    expect(
      Object.fromEntries(rows.map((r) => [String(r.studentId), r.status])),
    ).toEqual({ [id.an]: 'late', [id.binh]: 'absent' });
  });

  it('ô lịch tuần chưa có buổi: xem được giờ điểm danh, ngoài lượt không tạo buổi', async () => {
    for (const [now, state] of [
      ['17:59', 'not_open'],
      ['19:10', 'paused'],
      ['20:30', 'locked'],
    ]) {
      clock(now);
      expect((await marking('gv')).body).toMatchObject({
        sessionId: null,
        marking: { state },
      });
      const res = await timetable('gv', 'present');
      expect([res.status, res.body.code, res.body.state]).toEqual([
        409,
        'ATTENDANCE_CLOSED',
        state,
      ]);
    }
    expect(await m('Session').countDocuments()).toBe(0);
    clock('18:00');
    expect((await timetable('gv', 'present')).status).toBe(201);
    expect((await marking('gv')).body.sessionId).toEqual(expect.any(String));
  });

  it('xem giờ điểm danh: đúng quyền, đúng buổi', async () => {
    expect((await marking('admin')).status).toBe(200);
    expect((await marking('an')).status).toBe(403);
    expect((await marking('thay')).status).toBe(404);
    const at9 = `/marking?classId=${toan}&date=${DAY}&startTime=09:00`;
    expect((await send('gv', 'get', at9)).status).toBe(404);
    for (const bad of [
      `classId=${toan}&date=04/01/2027&startTime=18:00`,
      `classId=${toan}&date=${DAY}&startTime=25:99`,
      `classId=${toan}`,
    ]) {
      expect((await send('gv', 'get', `/marking?${bad}`)).status).toBe(400);
    }
    expect((await send('gv', 'get', '/marking?classId=x')).status).toBe(404);

    const sid = await session({ teacherId: id.thay });
    expect((await marking('thay')).body.sessionId).toBe(sid);
    expect((await marking('khac')).status).toBe(404);
    await m('Session').updateOne({ _id: sid }, { status: 'cancelled' });
    expect((await marking('gv')).status).toBe(404);
  });

  it('buổi đã dời: theo giờ mới; xin dời chưa duyệt: theo giờ đã duyệt', async () => {
    const moved = await session({
      startTime: at('08:00'),
      endTime: at('10:00'),
      fixedStart: at('18:00'),
    });
    clock('08:30');
    expect((await mark('gv', moved, 'present')).status).toBe(201);
    clock('18:30');
    expect((await mark('gv', moved, 'late')).body.state).toBe('locked');

    await m('Session').deleteMany({});
    await m('Attendance').deleteMany({});
    const asked = await session({
      startTime: at('08:00'),
      endTime: at('10:00'),
      status: 'pending',
      moveRequest: {
        startTime: at('18:00'),
        endTime: at('20:00'),
        requestedBy: id.gv,
      },
    });
    clock('08:30');
    expect((await mark('gv', asked, 'present')).body.state).toBe('not_open');
    expect((await roster('gv', asked)).marking.state).toBe('not_open');
    clock('18:30');
    expect((await roster('gv', asked)).marking.state).toBe('open');
    expect((await timetable('gv', 'present')).status).toBe(201);
    expect((await marking('gv')).body).toMatchObject({
      sessionId: asked,
      marking: { state: 'open' },
    });
  });

  it('bảo trì 18:30 đến 18:50: 19:10 vẫn điểm danh được, 19:20 thì đóng', async () => {
    const sid = await session();
    // Khoảng bảo trì được nạp từ database, không phải do test đặt thẳng.
    await m('Maintenance').create({
      _id: 'current',
      runs: [{ startedAt: at('18:30'), endedAt: at('18:50') }],
    });
    clock('19:10');
    await app.get(MaintenanceService).current();
    expect((await mark('gv', sid, 'present')).status).toBe(201);
    clock('19:20');
    expect((await mark('gv', sid, 'late')).body.state).toBe('paused');
    await m('Maintenance').deleteMany({});
  });

  it('nhắc giáo viên: cron nghỉ khi bảo trì', async () => {
    const service = app.get(AttendanceService);
    const run = jest.spyOn(service, 'remindTeachers').mockResolvedValue();
    const current = jest.spyOn(app.get(MaintenanceService), 'current');
    process.env.DISABLE_CRON = 'false';
    try {
      current.mockResolvedValue({ enabled: true } as Json);
      await service.handleScheduledReminders();
      expect(run).not.toHaveBeenCalled();
      current.mockResolvedValue({ enabled: false } as Json);
      await service.handleScheduledReminders();
      expect(run).toHaveBeenCalledTimes(1);
    } finally {
      process.env.DISABLE_CRON = 'true';
      run.mockRestore();
      current.mockRestore();
    }
  });
});
