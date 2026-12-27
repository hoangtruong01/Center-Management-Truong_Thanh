/**
 * Buổi thường thuộc lịch cố định của lớp: không xoá, không lưu trữ được. Web và mobile dựng ô lịch
 * từ lịch cố định khi không thấy bản ghi buổi, nên buổi biến mất sẽ hiện lại như vẫn học.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { AppValidationPipe } from '../src/common/validation';
import {
  addDaysToDateKey,
  vnDateKey,
  vnDateTime,
  vnDayOfWeek,
} from '../src/utils/vn-time';

const today = vnDateKey(new Date());
/** Ô cố định 06:00-07:30: trước 07:00 giờ VN là ngày hôm trước theo UTC. */
const future = addDaysToDateKey(today, 7);
const past = addDaysToDateKey(today, -7);
const slot = (startTime = '06:00', endTime = '07:30') => ({
  dayOfWeek: vnDayOfWeek(today),
  startTime,
  endTime,
});

describe('Xoá, lưu trữ buổi thuộc lịch cố định (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let token: string;
  let n = 0;
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const http = () => request(app.getHttpServer());
  const call = (
    method: 'get' | 'post' | 'patch' | 'delete',
    url: string,
    body?: object,
  ) => http()[method](url).set('Authorization', `Bearer ${token}`).send(body);
  const user = async (role: string) =>
    String(
      (
        await m('User').create({
          name: `Tên ${++n}`,
          email: `u${n}@fx.test`,
          role,
          status: 'active',
          passwordHash: await bcrypt.hash('Test123!', 4),
        })
      )._id,
    );
  const cls = async (extra: object = {}) =>
    String(
      (
        await m('ClassEntity').create({
          name: 'Toán 9',
          status: 'active',
          schedule: [slot()],
          ...extra,
        })
      )._id,
    );
  const session = async (
    classId: string,
    dateKey = future,
    from = '06:00',
    to = '07:30',
    extra: object = {},
  ) =>
    String(
      (
        await m('Session').create({
          classId,
          startTime: vnDateTime(dateKey, from),
          endTime: vnDateTime(dateKey, to),
          status: 'approved',
          ...extra,
        })
      )._id,
    );
  const raw = (id: string) => m('Session').findById(id).lean<any>();
  const blockedBy = async (id: string) =>
    (await call('get', `/sessions/${id}/delete-check`)).body.blockedBy;
  /** Cả hai đường đều bị chặn, bản ghi giữ nguyên. */
  const expectBlocked = async (id: string) => {
    const before = await raw(id);
    expect(await blockedBy(id)).toBe('FIXED_SCHEDULE');
    for (const res of [
      await call('delete', `/sessions/${id}`),
      await call('post', `/sessions/${id}/archive`, {}),
    ]) {
      expect([res.status, res.body.code, res.body.message]).toEqual([
        409,
        'SESSION_IN_FIXED_SCHEDULE',
        'Buổi này thuộc lịch cố định của lớp. Hãy dùng Cho nghỉ để báo nghỉ.',
      ]);
    }
    expect(await raw(id)).toEqual(before);
  };

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();
    await m('Session').init();
    await user('admin');
    token = (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'u1@fx.test', password: 'Test123!' })
    ).body.accessToken;
  });
  beforeEach(() =>
    Promise.all(
      ['ClassEntity', 'Session', 'Attendance'].map((x) => m(x).deleteMany({})),
    ),
  );
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('buổi đã báo nghỉ không biến mất khỏi lịch khi admin xoá hoặc lưu trữ', async () => {
    const lop = await cls();
    const id = (
      await call('post', '/sessions/skip-occurrence', {
        classId: lop,
        date: future,
        startTime: '06:00',
        reason: 'Nghỉ lễ',
      })
    ).body._id;
    const list = async () =>
      (
        await call(
          'get',
          `/sessions/schedule?classId=${lop}&startDate=${vnDateTime(future).toISOString()}` +
            `&endDate=${vnDateTime(future, '23:59').toISOString()}`,
        )
      ).body.map((s: any) => [s._id, s.status]);
    expect(await list()).toEqual([[id, 'cancelled']]);
    await call('delete', `/sessions/${id}`);
    expect(await list()).toEqual([[id, 'cancelled']]);
    await call('post', `/sessions/${id}/archive`, {});
    expect(await list()).toEqual([[id, 'cancelled']]);
    await expectBlocked(id);
  });

  it('chặn khi giao giờ với ô cố định, kể cả buổi đã qua, đã điểm danh, lệch giờ một phần', async () => {
    const lop = await cls({
      startDate: new Date(`${past}T00:00:00.000Z`),
      endDate: new Date(`${future}T00:00:00.000Z`),
    });
    const attended = await session(lop, past);
    await m('Attendance').create({
      sessionId: attended,
      studentId: await user('student'),
      status: 'present',
    });
    for (const id of [
      attended,
      await session(lop, future, '07:00', '08:30'),
      await session(lop, today, '06:00', '07:30', { status: 'pending' }),
    ]) {
      await expectBlocked(id);
    }
  });

  it('không chặn buổi ngoài lịch cố định, học bù, kiểm tra, ngoài khoảng ngày, lớp đã lưu trữ', async () => {
    const lop = await cls();
    const ended = await cls({ endDate: new Date(`${today}T00:00:00.000Z`) });
    const notYet = await cls({
      startDate: new Date(`${addDaysToDateKey(future, 1)}T00:00:00.000Z`),
    });
    const archived = await cls({ archivedAt: new Date(), status: 'inactive' });
    const make = [
      () => session(lop, addDaysToDateKey(future, 1)),
      () => session(lop, future, '07:30', '09:00'),
      () => session(lop, future, '06:00', '07:30', { type: 'makeup' }),
      () => session(lop, future, '06:00', '07:30', { type: 'exam' }),
      () => session(ended),
      () => session(notYet),
      () => session(archived),
    ];
    for (const create of make) {
      const a = await create();
      expect(await blockedBy(a)).toBeNull();
      expect((await call('delete', `/sessions/${a}`)).body).toEqual({
        deleted: true,
      });
      const b = await create();
      expect(
        (await call('post', `/sessions/${b}/archive`, {})).body,
      ).toMatchObject({ archived: true });
    }
  });

  it('còn buổi thường khác ở cùng ô: xoá được bản trùng, bản cuối cùng thì không', async () => {
    const lop = await cls();
    const keep = await session(lop, future, '06:00', '07:30', {
      status: 'cancelled',
    });
    const dup = await session(lop, future, '06:15', '07:30');
    // Học bù, buổi đã lưu trữ và buổi lớp khác không giữ được ô này.
    await session(lop, future, '06:00', '07:30', { type: 'makeup' });
    await session(await cls());
    expect(await blockedBy(dup)).toBeNull();
    expect((await call('post', `/sessions/${dup}/archive`, {})).status).toBe(
      200,
    );
    await expectBlocked(keep);
  });

  it('buổi trùm 2 ô cố định: phải còn buổi khác ở cả 2 ô', async () => {
    const lop = await cls({ schedule: [slot(), slot('08:00', '09:00')] });
    const wide = await session(lop, future, '06:00', '09:00');
    await session(lop, future, '06:30', '07:30');
    await expectBlocked(wide);
    await session(lop, future, '08:00', '09:00');
    expect(await blockedBy(wide)).toBeNull();
  });

  it('delete-check của người dùng và lớp trả blockedBy null; buổi đã lưu trữ vẫn báo ALREADY_ARCHIVED', async () => {
    const lop = await cls();
    const id = await session(lop, future, '06:00', '07:30', {
      archivedAt: new Date(),
      status: 'cancelled',
    });
    expect(await blockedBy(id)).toBeNull();
    expect((await call('delete', `/sessions/${id}`)).body.code).toBe(
      'ALREADY_ARCHIVED',
    );
    for (const url of [`/classes/${lop}`, `/users/${await user('student')}`]) {
      expect((await call('get', `${url}/delete-check`)).body).toMatchObject({
        blockedBy: null,
        activeClasses: [],
      });
    }
  });

  it('buổi đã qua, đã điểm danh nhầm: admin chuyển sang nghỉ kèm lý do, lượt điểm danh thôi được tính', async () => {
    const hs = await user('student');
    const lop = await cls({ studentIds: [hs] });
    const id = await session(lop, past);
    await m('Attendance').create({
      sessionId: id,
      studentId: hs,
      status: 'present',
    });
    const total = async () =>
      (await call('get', `/attendance/statistics?studentId=${hs}`)).body;
    const overall = async () =>
      (await call('get', '/admin/stats/overview')).body.attendanceRate;
    expect(await total()).toMatchObject({ present: 1, total: 1 });
    expect(await overall()).toBe(100);
    const res = await call('patch', `/sessions/${id}`, {
      status: 'cancelled',
      cancelReason: 'Điểm danh nhầm',
    });
    expect([res.status, res.body.status, res.body.cancelReason]).toEqual([
      200,
      'cancelled',
      'Điểm danh nhầm',
    ]);
    expect(await total()).toMatchObject({ present: 0, total: 0 });
    expect(await overall()).toBe(0);
    expect(await m('Attendance').countDocuments({ sessionId: id })).toBe(1);
    // Mở lại thì được tính lại.
    await call('patch', `/sessions/${id}`, { status: 'approved' }).expect(200);
    expect(await total()).toMatchObject({ present: 1, total: 1 });
  });
});
