/**
 * Điểm danh theo thời khoá biểu vào đúng giờ của buổi đã nghỉ: từ chối, không ghi nhầm sang buổi
 * khác trong ngày và không tạo lại buổi.
 */
import './marking-always-open';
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
  formatVnDate,
  vnDateKey,
  vnDateTime,
  vnDayOfWeek,
} from '../src/utils/vn-time';

// Ngày mai: buổi chưa bắt đầu nên còn cho nghỉ được.
const DATE = addDaysToDateKey(vnDateKey(new Date()), 1);
const NEXT_DATE = addDaysToDateKey(DATE, 1);
const at = (from: string, to: string, date = DATE) => ({
  startTime: vnDateTime(date, from).toISOString(),
  endTime: vnDateTime(date, to).toISOString(),
});

describe('Điểm danh vào giờ của buổi đã nghỉ (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let lop: string;
  let hs: string;
  const id: Record<string, string> = {};
  const token: Record<string, string> = {};
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const call = (
    method: 'post' | 'patch',
    url: string,
    body: object,
    who = 'admin',
  ) => {
    const http = request(app.getHttpServer());
    return http[method](url)
      .set('Authorization', `Bearer ${token[who]}`)
      .send(body);
  };
  const mark = (startTime: string | undefined, who = 'gv') =>
    call(
      'post',
      '/attendance/timetable?notify=1',
      {
        classId: lop,
        date: DATE,
        startTime,
        records: [{ studentId: hs, status: 'absent' }],
      },
      who,
    );
  const session = async (time: object, extra: object = {}) =>
    String(
      (
        await m('Session').create({
          classId: lop,
          status: 'approved',
          ...time,
          ...extra,
        })
      )._id,
    );
  const skip = (startTime: string) =>
    call('post', '/sessions/skip-occurrence', {
      classId: lop,
      date: DATE,
      startTime,
      reason: 'Nghỉ lễ',
    }).expect(201);
  const expectOff = async (res: request.Response, time = '18:00') => {
    const [dd, mm] = formatVnDate(vnDateTime(DATE)).split('/');
    expect([res.status, res.body.code, res.body.message]).toEqual([
      409,
      'SESSION_CANCELLED',
      `Buổi học lúc ${time} ngày ${dd}/${mm} đã được cho nghỉ, không điểm danh được.`,
    ]);
    expect(await m('Attendance').countDocuments()).toBe(0);
    expect(
      await m('Notification').countDocuments({ title: /vắng|điểm danh/i }),
    ).toBe(0);
  };
  const setSchedule = (...slots: Array<[string, string]>) =>
    m('ClassEntity').updateOne(
      { _id: lop },
      {
        schedule: slots.map(([startTime, endTime]) => ({
          dayOfWeek: vnDayOfWeek(DATE),
          startTime,
          endTime,
        })),
      },
    );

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
    await Promise.all([m('Session').init(), m('Attendance').init()]);
    const passwordHash = await bcrypt.hash('Test123!', 4);
    for (const [key, role] of [
      ['admin', 'admin'],
      ['gv', 'teacher'],
      ['thay', 'teacher'],
      ['la', 'teacher'],
      ['hs', 'student'],
    ]) {
      const email = `${key}@off.test`;
      const doc = await m('User').create({
        name: key,
        email,
        role,
        status: 'active',
        passwordHash,
      });
      id[key] = String(doc._id);
      token[key] = (
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email, password: 'Test123!' })
      ).body.accessToken as string;
    }
    hs = id.hs;
    await m('User').create({
      name: 'ph',
      email: 'ph@off.test',
      role: 'parent',
      status: 'active',
      passwordHash,
      childrenIds: [hs],
    });
  });
  beforeEach(async () => {
    for (const name of [
      'Session',
      'Attendance',
      'Notification',
      'ClassEntity',
    ]) {
      await m(name).deleteMany({});
    }
    lop = String(
      (
        await m('ClassEntity').create({
          name: 'Toán',
          teacherId: id.gv,
          studentIds: [hs],
        })
      )._id,
    );
    await setSchedule(['18:00', '19:30'], ['19:30', '21:00']);
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('hai buổi trong ngày, buổi đầu nghỉ: gửi giờ buổi đầu => 409, không ghi vào buổi sau, không báo phụ huynh', async () => {
    await session(at('19:30', '21:00'));
    await skip('18:00');
    for (const who of ['gv', 'admin'])
      await expectOff(await mark('18:00', who));
    const ok = await mark('19:30').expect(201);
    expect(ok.body).toMatchObject({ matchedBy: 'exact', startTime: '19:30' });
  });

  it('cả ngày chỉ có buổi đã nghỉ => 409, không tạo lại buổi', async () => {
    await skip('18:00');
    await expectOff(await mark('18:00'));
    expect(await m('Session').countDocuments()).toBe(1);
  });

  it('buổi nghỉ đã xê dịch trong ô (18:00 sang 18:30): gửi giờ nào của ô cũng 409', async () => {
    const shifted = await session(at('18:00', '19:30'));
    await session(at('20:00', '21:00'));
    await call('patch', `/sessions/${shifted}`, at('18:30', '19:30')).expect(
      200,
    );
    // Còn học thì giờ cũ vẫn vào được, đúng buổi của ô nên không cần xem lại.
    expect((await mark('18:00').expect(201)).body).toMatchObject({
      sessionId: shifted,
      needsReview: false,
    });
    await m('Attendance').deleteMany({});
    await m('Notification').deleteMany({});
    await call('patch', `/sessions/${shifted}`, { status: 'cancelled' }).expect(
      200,
    );
    await expectOff(await mark('18:30'), '18:30');
    await expectOff(await mark('18:00'));
  });

  it('buổi dời giờ trong ngày, gửi giờ cũ: vẫn vào đúng buổi đã dời, kể cả khi ngày đó có buổi khác gần hơn', async () => {
    const moved = await session(at('18:00', '19:30'));
    await call('patch', `/sessions/${moved}`, at('08:00', '09:30')).expect(200);
    const one = await mark('18:00').expect(201);
    expect(one.body).toMatchObject({
      sessionId: moved,
      matchedBy: 'fallback',
      needsReview: false,
    });
    await session(at('19:30', '21:00'));
    expect((await mark('18:00').expect(201)).body.sessionId).toBe(moved);
    // Buổi đã dời mà sau đó nghỉ luôn thì giờ cũ cũng không điểm danh được.
    await m('Attendance').deleteMany({});
    await m('Notification').deleteMany({});
    await call('patch', `/sessions/${moved}`, { status: 'cancelled' }).expect(
      200,
    );
    await expectOff(await mark('18:00'));
  });

  it('buổi dời sang ngày khác, gửi giờ cũ => 409, không tạo thêm buổi ở giờ cũ', async () => {
    const moved = await session(at('18:00', '19:30'));
    await call(
      'patch',
      `/sessions/${moved}`,
      at('18:00', '19:30', NEXT_DATE),
    ).expect(200);
    const before = await m('Session').countDocuments();
    await expectOff(await mark('18:00'));
    expect(await m('Session').countDocuments()).toBe(before);
  });

  it('cho nghỉ rồi tạo buổi mới cùng giờ: ghi vào buổi mới', async () => {
    await skip('18:00');
    const fresh = await session(at('18:00', '19:30'));
    const res = await mark('18:00').expect(201);
    expect(res.body).toMatchObject({ sessionId: fresh, matchedBy: 'exact' });
  });

  it('giờ lệch không khớp buổi nào: vẫn tự đoán như trước dù ngày đó có buổi nghỉ', async () => {
    await skip('18:00');
    const other = await session(at('19:30', '21:00'));
    const res = await mark('17:45').expect(201);
    expect(res.body).toMatchObject({ sessionId: other, matchedBy: 'fallback' });
    // App cũ không gửi giờ cũng vậy.
    expect((await mark(undefined).expect(201)).body.sessionId).toBe(other);
  });

  it('buổi bù, kiểm tra đã nghỉ hoặc buổi đã lưu trữ ở đúng giờ ô cố định: ô vẫn học', async () => {
    await session(at('18:00', '19:30'), { type: 'exam', status: 'cancelled' });
    await session(at('18:00', '19:30'), {
      status: 'cancelled',
      archivedAt: new Date(),
    });
    const res = await mark('18:00').expect(201);
    expect(res.body).toMatchObject({ matchedBy: 'exact', startTime: '18:00' });
  });

  it('buổi bù ngoài lịch cố định đã nghỉ => 409', async () => {
    await session(at('08:00', '09:30'), {
      type: 'makeup',
      status: 'cancelled',
    });
    await session(at('19:30', '21:00'));
    await expectOff(await mark('08:00'), '08:00');
  });

  it('người dạy thay: buổi của mình đã nghỉ => 409, kể cả khi còn buổi khác; GV không liên quan vẫn 404', async () => {
    const sub = await session(at('18:00', '19:30'), {
      teacherId: id.thay,
      status: 'cancelled',
    });
    await expectOff(await mark('18:00', 'thay'));
    await session(at('19:30', '21:00'), { teacherId: id.thay });
    await expectOff(await mark('18:00', 'thay'));
    await mark('18:00', 'la').expect(404);
    // Buổi nghỉ giao người khác thì GV không có buổi nào trong ngày vẫn là 404.
    await m('Session').deleteMany({ _id: { $ne: sub } });
    await m('Session').updateOne({ _id: sub }, { teacherId: id.gv });
    await mark('18:00', 'thay').expect(404);
  });
});
