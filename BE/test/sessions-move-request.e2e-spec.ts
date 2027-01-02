/**
 * CLS-10: GV xin dời buổi đã duyệt. Trong lúc chờ, admin và GV thấy giờ cũ và người xin. Không
 * duyệt thì buổi về giờ cũ; không về được thì nghỉ ở giờ cũ để xếp bù, không bao giờ mất buổi.
 */
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AttendanceService } from '../src/attendance/attendance.service';
import { AppValidationPipe } from '../src/common/validation';
import { pushTextFor } from '../src/push/push.service';
import {
  addDaysToDateKey,
  formatVnDate,
  vnDateKey,
  vnDateTime,
  vnDayOfWeek,
} from '../src/utils/vn-time';

const today = vnDateKey(new Date());
const day = (n: number) => addDaysToDateKey(today, n);
const at = (n: number, from: string, to: string) => ({
  startTime: vnDateTime(day(n), from).toISOString(),
  endTime: vnDateTime(day(n), to).toISOString(),
});
const when = (n: number, time: string) =>
  `${time} ngày ${formatVnDate(day(n))}`;
/** Ô cố định của lớp: 18:00-19:30 cùng thứ với hôm nay, và 18:00-19:30 của ngày hôm sau. */
const SLOT = at(7, '18:00', '19:30');
const SLOT_B = at(8, '18:00', '19:30');
const TO = at(10, '19:00', '20:30');
const REJECTED = 'Yêu cầu dời giờ không được duyệt';

describe('GV xin dời buổi (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const http = () => request(app.getHttpServer());
  const token: Record<string, string> = {};
  const uid: Record<string, string> = {};
  let lop: string;
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const call = (
    method: 'get' | 'post' | 'patch',
    url: string,
    body?: object,
    who = 'admin',
  ) =>
    http()[method](url).set('Authorization', `Bearer ${token[who]}`).send(body);
  const patch = (id: string, body: object, who = 'admin') =>
    call('patch', `/sessions/${id}`, body, who);
  const ask = (id: string, to: object = TO, who = 'gv') =>
    patch(id, to, who).expect(200);
  const reject = (id: string, cancelReason?: string) =>
    patch(id, {
      status: 'cancelled',
      ...(cancelReason ? { cancelReason } : {}),
    }).expect(200);
  const session = async (
    time: { startTime: string; endTime: string } = SLOT,
    extra: object = {},
  ) =>
    String(
      (
        await m('Session').create({
          classId: lop,
          ...time,
          status: 'approved',
          ...extra,
        })
      )._id,
    );
  const raw = (id: string) =>
    m('Session').findById(id).select('+moveRequest').lean<any>();
  const schedule = (who: string) =>
    call(
      'get',
      `/sessions/schedule?startDate=${vnDateTime(day(-30)).toISOString()}&endDate=${vnDateTime(day(60)).toISOString()}`,
      undefined,
      who,
    ).then((r) => r.body as any[]);
  /** Lịch HS thấy: [giờ bắt đầu, trạng thái, lý do]. */
  const seen = async () =>
    (await schedule('hs')).map((s) => [
      s.startTime,
      s.status,
      s.cancelReason ?? null,
    ]);
  const open = (t: { startTime: string }, status = 'approved') => [
    t.startTime,
    status,
    null,
  ];
  const off = (t: { startTime: string }, reason: string) => [
    t.startTime,
    'cancelled',
    reason,
  ];
  /** Thông báo của một người: [tiêu đề, nội dung], cũ nhất trước. */
  const inbox = async (who: string) =>
    (
      await m('Notification')
        .find({ userId: uid[who] })
        .sort({ createdAt: 1, _id: 1 })
        .lean<any[]>()
    ).map((n) => [n.title, n.body]);
  const attend = (sessionId: string, extra: object = {}) =>
    m('Attendance').create({
      sessionId,
      studentId: uid.hs,
      status: 'present',
      markedBy: uid.gv,
      source: 'manual',
      ...extra,
    });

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
    const passwordHash = await bcrypt.hash('Test123!', 4);
    for (const [key, role] of [
      ['admin', 'admin'],
      ['gv', 'teacher'],
      ['thay', 'teacher'],
      ['hs', 'student'],
      ['ph', 'parent'],
    ]) {
      const user = await m('User').create({
        name: key,
        email: `${key}@req.test`,
        role,
        status: 'active',
        passwordHash,
        ...(key === 'ph' ? { childrenIds: [uid.hs] } : {}),
      });
      uid[key] = String(user._id);
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: `${key}@req.test`, password: 'Test123!' });
      token[key] = res.body.accessToken as string;
    }
  });
  beforeEach(async () => {
    await Promise.all(
      ['ClassEntity', 'Session', 'Attendance', 'Notification'].map((x) =>
        m(x).deleteMany({}),
      ),
    );
    lop = String(
      (
        await m('ClassEntity').create({
          name: 'Toán',
          status: 'active',
          teacherId: uid.gv,
          studentIds: [uid.hs],
          enrollments: [
            {
              studentId: uid.hs,
              enrolledAt: vnDateTime(day(-60)),
              enrolledAtSource: 'exact',
            },
          ],
          schedule: [0, 1].map((n) => ({
            dayOfWeek: vnDayOfWeek(day(n)),
            startTime: '18:00',
            endTime: '19:30',
          })),
        })
      )._id,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('giờ cũ và người xin dời', () => {
    it('admin và GV của buổi thấy, HS và PH không; xin dời tiếp vẫn là giờ đã duyệt', async () => {
      const id = await session();
      await ask(id);
      const again = at(11, '08:00', '09:30');
      await ask(id, again);
      for (const who of ['admin', 'gv']) {
        const one = (await call('get', `/sessions/${id}`, undefined, who)).body;
        for (const s of [one, (await schedule(who))[0]]) {
          expect(s).toMatchObject({
            _id: id,
            status: 'pending',
            ...again,
            moveRequest: {
              ...SLOT,
              requestedBy: { _id: uid.gv, name: 'gv' },
            },
          });
          expect(Date.parse(s.moveRequest.requestedAt)).toBeGreaterThan(0);
        }
      }
      for (const who of ['hs', 'ph']) {
        for (const body of [
          await schedule(who),
          (await call('get', `/sessions/${id}`, undefined, who)).body,
          (await call('get', '/sessions', undefined, who)).body,
        ]) {
          expect(JSON.stringify(body)).toContain(id);
          expect(JSON.stringify(body)).not.toContain('moveRequest');
        }
      }
    });

    it('GV dạy thay xin dời: ghi đúng người xin', async () => {
      const id = await session(SLOT, { teacherId: uid.thay });
      await ask(id, TO, 'thay');
      const { moveRequest } = (await call('get', `/sessions/${id}`)).body;
      expect(moveRequest.requestedBy).toEqual({ _id: uid.thay, name: 'thay' });
    });

    it('duyệt xong thì không còn trả; GV nhận thông báo cho từng lần dời', async () => {
      const id = await session();
      await ask(id);
      await patch(id, { status: 'approved' }).expect(200);
      expect((await schedule('admin')).every((s) => !s.moveRequest)).toBe(true);
      const next = at(11, '08:00', '09:30');
      await ask(id, next);
      await patch(id, { status: 'approved' }).expect(200);
      await patch(id, { status: 'approved' }).expect(200);
      expect((await raw(id)).moveRequest).toBeUndefined();
      expect(await inbox('gv')).toEqual([
        [
          'Yêu cầu dời buổi đã được duyệt',
          `Buổi Toán ${when(7, '18:00')} được dời sang ${when(10, '19:00')}.`,
        ],
        [
          'Yêu cầu dời buổi đã được duyệt',
          `Buổi Toán ${when(10, '19:00')} được dời sang ${when(11, '08:00')}.`,
        ],
      ]);
    });

    it('admin tự dời, hoặc GV sửa buổi chờ duyệt do mình tạo: không phải xin dời', async () => {
      const id = await session();
      await patch(id, TO).expect(200);
      expect((await raw(id)).moveRequest).toBeUndefined();
      const made = await session(SLOT_B, {
        status: 'pending',
        createdBy: uid.gv,
        type: 'makeup',
      });
      await ask(made, at(12, '08:00', '09:00'));
      expect((await raw(made)).moveRequest).toBeUndefined();
      // Không duyệt buổi GV mới tạo: nghỉ như trước, kèm lý do admin nhập.
      const res = await reject(made, 'Hết phòng');
      expect(res.body).toMatchObject({
        status: 'cancelled',
        cancelReason: 'Hết phòng',
        ...at(12, '08:00', '09:00'),
      });
      expect((await inbox('gv')).map(([title]) => title)).toEqual([
        'Đổi lịch học',
        'Buổi học không được duyệt',
      ]);
    });

    it('GV gửi lại đúng giờ cũ khi sửa phòng: buổi vẫn đã duyệt', async () => {
      const id = await session();
      const res = await patch(id, { ...SLOT, room: 'P2' }, 'gv').expect(200);
      expect(res.body).toMatchObject({ status: 'approved', room: 'P2' });
    });
  });

  describe('admin không duyệt', () => {
    it('giờ cũ chưa qua: buổi về giờ cũ như trước khi xin; báo GV kèm lý do, không báo HS, PH', async () => {
      const approvedAt = new Date('2026-01-02T03:04:05Z');
      const id = await session(SLOT, {
        room: 'P1',
        approvedBy: uid.admin,
        approvedAt,
      });
      await ask(id, { ...TO, room: 'P9' });
      await ask(id, at(11, '08:00', '09:30'));
      const res = await reject(id, 'Phòng kín lịch');
      expect(res.body).toMatchObject({ status: 'approved', ...SLOT });
      const now = await raw(id);
      expect(now).toMatchObject({ room: 'P1', approvedAt, isActive: true });
      expect(String(now.approvedBy)).toBe(uid.admin);
      for (const field of [
        'moveRequest',
        'cancelReason',
        'cancelledAt',
        'cancelledBy',
      ]) {
        expect(now[field]).toBeUndefined();
      }
      expect(await seen()).toEqual([open(SLOT)]);
      expect(await inbox('gv')).toEqual([
        [
          'Yêu cầu dời buổi không được duyệt',
          `Buổi Toán ${when(7, '18:00')} giữ nguyên giờ cũ. Lý do: Phòng kín lịch`,
        ],
      ]);
      for (const who of ['hs', 'ph', 'admin'])
        expect(await inbox(who)).toEqual([]);
      // Màn hình khoá không hiện lý do admin ghi.
      const saved = await m('Notification')
        .findOne({ userId: uid.gv })
        .lean<any>();
      expect(pushTextFor(saved).body).toBe(
        `Buổi Toán ${when(7, '18:00')} giữ nguyên giờ cũ. Mở ứng dụng để xem lý do.`,
      );

      // Xin lại rồi lại bị từ chối: vẫn báo, không bị coi là trùng.
      await ask(id);
      await reject(id);
      expect(await inbox('gv')).toHaveLength(2);
    });

    it('buổi đã xê dịch trong ô: về đúng giờ đã xê dịch, vẫn thuộc ô đó', async () => {
      const id = await session();
      const shifted = at(7, '18:30', '20:00');
      await patch(id, shifted).expect(200);
      await ask(id);
      await reject(id);
      expect(await raw(id)).toMatchObject({
        startTime: new Date(shifted.startTime),
        fixedStart: new Date(SLOT.startTime),
        status: 'approved',
      });
      expect(await seen()).toEqual([open(shifted)]);
    });

    const PAST = at(-1, '18:00', '19:30');
    it.each([
      ['chưa ai điểm danh', false],
      ['chỉ có vắng do hệ thống tự ghi', true],
    ])(
      'giờ cũ đã qua, %s: nghỉ ở giờ cũ, báo GV và admin xếp bù, không bị ghi vắng',
      async (_, auto) => {
        const id = await session(PAST);
        if (auto) await attend(id, { status: 'absent', source: 'auto' });
        await ask(id);
        const res = await reject(id, 'Phòng kín lịch');
        expect(res.body).toMatchObject({
          status: 'cancelled',
          cancelReason: REJECTED,
          ...PAST,
        });
        expect(await seen()).toEqual([off(PAST, REJECTED)]);
        const what = `Buổi Toán ${when(-1, '18:00')} chuyển thành nghỉ vì giờ cũ đã qua mà chưa điểm danh. Cần xếp buổi bù.`;
        expect(await inbox('gv')).toEqual([
          [
            'Yêu cầu dời buổi không được duyệt',
            `${what} Lý do: Phòng kín lịch`,
          ],
        ]);
        expect(await inbox('admin')).toEqual([
          ['Cần xếp buổi bù', `${REJECTED}. ${what}`],
        ]);

        const before = await m('Attendance').countDocuments();
        await app.get(AttendanceService).runAttendanceScan();
        expect(await m('Attendance').countDocuments()).toBe(before);
        for (const who of ['hs', 'ph']) expect(await inbox(who)).toEqual([]);
        const stats = await call(
          'get',
          `/attendance/statistics?studentId=${uid.hs}`,
        );
        expect(stats.body.total).toBe(0);
      },
    );

    it('giờ cũ đã qua mà đã điểm danh: về giờ cũ, giữ điểm danh, kể cả khi GV có lịch khác', async () => {
      const id = await session(PAST);
      await ask(id);
      await attend(id);
      const other = await m('ClassEntity').create({
        name: 'Lý',
        teacherId: uid.gv,
      });
      await session(PAST, { classId: other._id });
      const res = await reject(id);
      expect(res.body).toMatchObject({ status: 'approved', ...PAST });
      const stats = await call(
        'get',
        `/attendance/statistics?studentId=${uid.hs}`,
      );
      expect(stats.body).toMatchObject({ total: 1, present: 1 });
      expect(await inbox('admin')).toEqual([]);
    });

    it('GV đã có lịch khác vào giờ cũ: vẫn từ chối được, buổi nghỉ, báo cả HS và PH', async () => {
      const id = await session();
      await ask(id);
      const other = await m('ClassEntity').create({
        name: 'Lý',
        status: 'active',
        teacherId: uid.gv,
      });
      await call('post', '/sessions', {
        classId: String(other._id),
        ...at(7, '19:00', '20:00'),
      }).expect(201);
      const reason = `${REJECTED}, giáo viên bận giờ cũ`;
      const res = await reject(id);
      expect(res.body).toMatchObject({
        status: 'cancelled',
        cancelReason: reason,
        ...SLOT,
      });
      expect(await seen()).toEqual([off(SLOT, reason)]);
      const what = `Buổi Toán ${when(7, '18:00')} chuyển thành nghỉ vì giáo viên đã có lịch khác vào giờ cũ. Cần xếp buổi bù.`;
      expect(await inbox('gv')).toEqual([
        ['Yêu cầu dời buổi không được duyệt', what],
      ]);
      expect(await inbox('admin')).toEqual([
        ['Cần xếp buổi bù', `${REJECTED}. ${what}`],
      ]);
      for (const who of ['hs', 'ph']) {
        expect(await inbox(who)).toEqual([
          [
            'Lớp nghỉ học',
            `Lớp Toán nghỉ buổi 18:00–19:30 ngày ${formatVnDate(day(7))}. Lý do: ${reason}`,
          ],
        ]);
      }
    });

    it('trong lúc chờ, admin đã cho nghỉ ô cũ: từ chối không làm lớp học lại, không báo HS lần nữa', async () => {
      const id = await session();
      await ask(id);
      await call('post', '/sessions/skip-occurrence', {
        classId: lop,
        date: day(7),
        startTime: '18:00',
        reason: 'Nghỉ lễ',
      }).expect(201);
      expect(await inbox('hs')).toHaveLength(1);
      const res = await reject(id);
      expect(res.body).toMatchObject({ status: 'cancelled', ...SLOT });
      expect((await seen()).map(([, status]) => status)).toEqual([
        'cancelled',
        'cancelled',
      ]);
      expect(await inbox('hs')).toHaveLength(1);
      expect(await inbox('admin')).toEqual([]);
    });

    it('trong lúc chờ, ô cũ đã có buổi khác của lớp: từ chối không báo lỗi, chỉ còn một buổi học', async () => {
      const id = await session();
      await ask(id);
      const other = await session();
      await attend(id);
      await reject(id);
      expect((await raw(id)).status).toBe('cancelled');
      expect((await raw(other)).status).toBe('approved');
    });

    it('buổi bù đã duyệt mà GV xin dời: về giờ cũ, không báo HS lần nữa', async () => {
      const slot = at(9, '08:00', '09:30');
      const { body } = await call('post', '/sessions', {
        classId: lop,
        ...slot,
        type: 'makeup',
      }).expect(201);
      const id = body._id as string;
      const told = await inbox('hs');
      expect(told).toHaveLength(1);
      await ask(id);
      const res = await reject(id);
      expect(res.body).toMatchObject({ status: 'approved', ...slot });
      expect(await inbox('hs')).toEqual(told);
    });
  });

  describe('GV rút yêu cầu', () => {
    it('buổi về giờ đã duyệt, không bị huỷ; người xin rút được dù buổi do admin tạo', async () => {
      const id = await session(SLOT, { createdBy: uid.admin });
      await ask(id);
      const res = await patch(id, { status: 'cancelled' }, 'gv').expect(200);
      expect(res.body).toMatchObject({ status: 'approved', ...SLOT });
      for (const who of ['gv', 'admin', 'hs'])
        expect(await inbox(who)).toEqual([]);
      // Buổi đã duyệt thì GV không tự huỷ được.
      const again = await patch(id, { status: 'cancelled' }, 'gv');
      expect(again.body.code).toBe('SESSION_FIELD_ADMIN_ONLY');
    });

    it('GV khác của buổi không rút hộ được', async () => {
      const id = await session(SLOT, {
        teacherId: uid.thay,
        createdBy: uid.admin,
      });
      await ask(id, TO, 'thay');
      await patch(id, { status: 'cancelled' }, 'gv').expect(403);
      expect((await raw(id)).status).toBe('pending');
    });

    it('giờ cũ đã qua mà chưa điểm danh: buổi nghỉ, báo admin xếp bù', async () => {
      const past = at(-1, '18:00', '19:30');
      const id = await session(past);
      await ask(id);
      const res = await patch(id, { status: 'cancelled' }, 'gv').expect(200);
      expect(res.body).toMatchObject({
        status: 'cancelled',
        cancelReason: 'Giáo viên đã rút yêu cầu dời giờ',
        ...past,
      });
      expect((await inbox('admin')).map(([title]) => title)).toEqual([
        'Cần xếp buổi bù',
      ]);
    });
  });

  describe('trong lúc chờ duyệt', () => {
    it('GV dời qua một ô cố định khác rồi đi tiếp: chỉ ô đã duyệt bị nghỉ', async () => {
      const id = await session();
      await ask(id, SLOT_B);
      await ask(id, TO);
      await patch(id, { status: 'approved' }).expect(200);
      expect(await seen()).toEqual([
        off(SLOT, `Đã dời sang ${when(10, '19:00')}`),
        open(TO),
      ]);
    });

    it('"Huỷ + bù": nghỉ ở giờ cũ mà HS đang thấy, có buổi bù', async () => {
      const id = await session();
      await ask(id);
      const makeup = at(12, '08:00', '09:30');
      await call('post', `/sessions/${id}/cancel-and-makeup`, {
        makeupStartTime: makeup.startTime,
        makeupEndTime: makeup.endTime,
        reason: 'Hết phòng',
      }).expect(201);
      expect(await seen()).toEqual([off(SLOT, 'Hết phòng'), open(makeup)]);
      expect((await raw(id)).moveRequest).toBeUndefined();
    });

    it('"Cho nghỉ" ô cũ khi GV xin dời trong ô: nghỉ ở giờ cũ; khôi phục thì học giờ cũ', async () => {
      const id = await session();
      await ask(id, at(7, '18:30', '20:00'));
      const skip = {
        classId: lop,
        date: day(7),
        startTime: '18:00',
        reason: 'Nghỉ lễ',
      };
      const res = await call('post', '/sessions/skip-occurrence', skip);
      expect(res.body).toMatchObject({ _id: id, ...SLOT });
      expect(await seen()).toEqual([off(SLOT, 'Nghỉ lễ')]);
      await patch(id, { status: 'approved' }).expect(200);
      expect(await raw(id)).toMatchObject({
        status: 'approved',
        startTime: new Date(SLOT.startTime),
      });
    });

    it('"Cho nghỉ" ô mà GV đang xin dời tới: ô đó nghỉ, ô cũ vẫn học', async () => {
      const id = await session();
      await ask(id, SLOT_B);
      const res = await call('post', '/sessions/skip-occurrence', {
        classId: lop,
        date: day(8),
        startTime: '18:00',
        reason: 'Nghỉ lễ',
      }).expect(201);
      expect(res.body.startTime).toBe(SLOT_B.startTime);
      // Ô cũ không có bản ghi nào: web và mobile dựng từ lịch cố định, vẫn học.
      expect(await seen()).toEqual([off(SLOT_B, 'Nghỉ lễ')]);
    });

    it('lịch lớp đổi giờ rồi mới duyệt: buổi nghỉ ghi ở giờ mới của ô', async () => {
      const id = await session();
      await ask(id);
      await m('ClassEntity').updateOne(
        { _id: lop },
        { $set: { 'schedule.0.startTime': '18:15' } },
      );
      await patch(id, { status: 'approved' }).expect(200);
      expect((await seen())[0]).toEqual(
        off(at(7, '18:15', '19:30'), `Đã dời sang ${when(10, '19:00')}`),
      );
    });

    it('admin chuyển buổi sang lớp khác: không còn giờ cũ, từ chối thì nghỉ như buổi mới', async () => {
      const id = await session();
      await ask(id);
      const other = await m('ClassEntity').create({
        name: 'Lý',
        status: 'active',
        teacherId: uid.gv,
      });
      await patch(id, { classId: String(other._id) }).expect(200);
      expect((await raw(id)).moveRequest).toBeUndefined();
      const res = await reject(id, 'Nhầm lớp');
      expect(res.body).toMatchObject({
        status: 'cancelled',
        cancelReason: 'Nhầm lớp',
        ...TO,
      });
      // Đổi lớp và cho nghỉ trong một lần gọi: cũng không kéo buổi về giờ của lớp cũ.
      const both = await session(SLOT_B);
      await ask(both);
      const once = await patch(both, {
        status: 'cancelled',
        classId: String(other._id),
      }).expect(200);
      expect(once.body).toMatchObject({ status: 'cancelled', ...TO });
    });

    it('buổi GV mới tạo ở ô cố định, chưa từng duyệt: admin dời rồi duyệt thì ô đó vẫn học', async () => {
      const made = await session(SLOT, {
        status: 'pending',
        createdBy: uid.gv,
      });
      await patch(made, { status: 'approved', ...TO }).expect(200);
      expect(await seen()).toEqual([open(TO)]);
    });

    it('duyệt lỗi đúng lúc ghi: buổi vẫn chờ duyệt, ô cũ không bị báo nghỉ', async () => {
      const id = await session();
      await ask(id);
      jest.spyOn(m('Session'), 'findOneAndUpdate').mockImplementationOnce(
        () =>
          ({
            exec: () => Promise.reject(new Error('mất kết nối')),
          }) as never,
      );
      await patch(id, { status: 'approved' }).expect(500);
      expect(await m('Session').countDocuments()).toBe(1);
      expect((await raw(id)).status).toBe('pending');
    });

    it('admin duyệt và GV rút cùng lúc: chỉ một kết quả, dữ liệu khớp nhau', async () => {
      const id = await session();
      await ask(id);
      await Promise.all([
        patch(id, { status: 'approved' }),
        patch(id, { status: 'cancelled' }, 'gv'),
      ]);
      const now = await raw(id);
      expect(now.moveRequest).toBeUndefined();
      expect(now.status).toBe('approved');
      expect(await seen()).toEqual(
        now.startTime.toISOString() === SLOT.startTime
          ? [open(SLOT)]
          : [off(SLOT, `Đã dời sang ${when(10, '19:00')}`), open(TO)],
      );
    });
  });
});
