/**
 * Dời buổi thường khỏi ô lịch cố định: ô cũ có một buổi nghỉ "Đã dời sang ...". Web và mobile dựng
 * ô từ lịch cố định khi không thấy bản ghi, nên thiếu buổi nghỉ này thì HS thấy học cả hai giờ.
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
import { syncMovedSlots } from '../src/sessions/moved-slots';
import { ArchiveService } from '../src/archive/archive.service';
import { AttendanceService } from '../src/attendance/attendance.service';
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
const movedTo = (n: number, time: string) =>
  `Đã dời sang ${time} ngày ${formatVnDate(day(n))}`;
/** Ô cố định: 18:00-19:30 cùng thứ với hôm nay, tức các ngày 7, 14... */
const SLOT = at(7, '18:00', '19:30');

describe('Dời buổi khỏi lịch cố định (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let admin: string;
  let gvToken: string;
  let hsToken: string;
  let gv: string;
  let hs: string;
  let lop: string;
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const http = () => request(app.getHttpServer());
  const call = (
    method: 'get' | 'post' | 'patch' | 'delete',
    url: string,
    body?: object,
    token = admin,
  ) => http()[method](url).set('Authorization', `Bearer ${token}`).send(body);
  const patch = (id: string, body: object, token = admin) =>
    call('patch', `/sessions/${id}`, body, token);
  const user = async (key: string, role: string) =>
    String(
      (
        await m('User').create({
          name: key,
          email: `${key}@mv.test`,
          role,
          status: 'active',
          passwordHash: await bcrypt.hash('Test123!', 4),
        })
      )._id,
    );
  const login = async (key: string) =>
    (
      await http()
        .post('/auth/login')
        .send({ email: `${key}@mv.test`, password: 'Test123!' })
    ).body.accessToken as string;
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
  /** Các buổi nghỉ do hệ thống ghi ở ô cũ, sớm nhất trước. */
  const oldSlots = () =>
    m('Session')
      .find({ oldSlotOf: { $exists: true } })
      .sort({ startTime: 1 })
      .lean<any[]>();
  const oldSlot = async () => String((await oldSlots())[0]._id);
  const reopen = (id: string, body: object = { status: 'approved' }) =>
    patch(id, body);
  /** movedToSessionId mà API trả cho một buổi. */
  const pointer = async (id: string) =>
    (await call('get', `/sessions/${id}`)).body.movedToSessionId;
  const cancel = (id: string, cancelReason = 'Hết phòng') =>
    patch(id, { status: 'cancelled', cancelReason }).expect(200);
  /** Lịch HS thấy: [giờ bắt đầu, trạng thái, lý do]. */
  const seen = async (token = hsToken) =>
    (
      await call(
        'get',
        `/sessions/schedule?startDate=${vnDateTime(day(-30)).toISOString()}&endDate=${vnDateTime(day(60)).toISOString()}`,
        undefined,
        token,
      )
    ).body.map((s: any) => [s.startTime, s.status, s.cancelReason ?? null]);
  const off = (reason: string, time = SLOT) => [
    time.startTime,
    'cancelled',
    reason,
  ];
  const open = (time: { startTime: string }, status = 'approved') => [
    time.startTime,
    status,
    null,
  ];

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
    await user('admin', 'admin');
    gv = await user('gv', 'teacher');
    hs = await user('hs', 'student');
    [admin, gvToken, hsToken] = [
      await login('admin'),
      await login('gv'),
      await login('hs'),
    ];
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
          teacherId: gv,
          studentIds: [hs],
          schedule: [
            {
              dayOfWeek: vnDayOfWeek(today),
              startTime: '18:00',
              endTime: '19:30',
            },
          ],
        })
      )._id,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('dời sang ngày khác: HS thấy buổi nghỉ ở ô cũ và buổi ở giờ mới; dạng trả về không đổi', async () => {
    const id = await session();
    const before = (await call('get', `/sessions/${id}`)).body;
    const to = at(8, '19:00', '20:30');
    const res = await patch(id, to);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ _id: id, status: 'approved', ...to });
    expect(await seen()).toEqual([off(movedTo(8, '19:00')), open(to)]);
    const after = (await call('get', `/sessions/${id}`)).body;
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    // Chỉ buổi nghỉ ở ô cũ có movedToSessionId. Trường nội bộ không lộ ra.
    const range = `startDate=${day(1)}&endDate=${day(20)}`;
    for (const url of [
      '/sessions',
      `/sessions?classId=${lop}`,
      `/sessions/schedule?${range}`,
    ]) {
      for (const token of [admin, gvToken, hsToken]) {
        const { body } = await call('get', url, undefined, token);
        expect(
          body.map((s: any) => [s.status, s.movedToSessionId ?? null]),
        ).toEqual([
          ['cancelled', id],
          ['approved', null],
        ]);
        expect(JSON.stringify(body)).not.toMatch(
          /oldSlotOf|restoredSlotOf|moveRequest/,
        );
      }
    }
    // Chỉ báo đổi lịch cho HS và GV, không báo lớp nghỉ.
    expect(
      (await m('Notification').find().lean<any[]>()).map((n) => n.title),
    ).toEqual(['Đổi lịch học', 'Đổi lịch học']);
  });

  it('thống kê buổi học không đếm ô cũ của buổi đã dời', async () => {
    const id = await session();
    const stats = async () =>
      (
        await call(
          'get',
          `/sessions/statistics?startDate=${day(1)}&endDate=${day(20)}`,
        )
      ).body;
    const before = await stats();
    expect(before.total).toBe(1);
    await patch(id, at(8, '19:00', '20:30')).expect(200);
    expect(await stats()).toEqual(before);
  });

  it('buổi đã dời đổi sang lớp khác: ô cũ của lớp không còn hẹn giờ, khôi phục được', async () => {
    const id = await session();
    await patch(id, at(8, '19:00', '20:30')).expect(200);
    const other = String((await m('ClassEntity').create({ name: 'Lý' }))._id);
    await patch(id, { classId: other }).expect(200);
    expect(await seen()).toEqual([off('')]);
    // Lớp Lý dùng buổi đó ở đúng giờ cũ: ô của lớp Toán vẫn nghỉ, không bị gỡ.
    await patch(id, SLOT).expect(200);
    expect(await seen()).toEqual([off('')]);
    const old = await oldSlot();
    expect(await pointer(old)).toBeNull();
    await patch(id, { status: 'cancelled' }).expect(200);
    await reopen(old).expect(200);
  });

  it('GV dời, admin đổi lớp rồi mới duyệt: không báo nghỉ nhầm cho lớp mới', async () => {
    const id = await session();
    await patch(id, at(8, '19:00', '20:30'), gvToken).expect(200);
    const { schedule } = await m('ClassEntity').findById(lop).lean<any>();
    const other = await m('ClassEntity').create({ name: 'Lý', schedule });
    await patch(id, { classId: String(other._id) }).expect(200);
    await patch(id, { status: 'approved' }).expect(200);
    expect(await m('Session').countDocuments()).toBe(1);
  });

  it('dời trong ngày: hết giao giờ với ô cũ thì ghi, còn giao thì không', async () => {
    const id = await session();
    const near = at(7, '19:00', '20:30');
    await patch(id, near).expect(200);
    expect(await seen()).toEqual([open(near)]);
    const later = at(7, '20:00', '21:30');
    await patch(id, later).expect(200);
    expect(await seen()).toEqual([off(movedTo(7, '20:00')), open(later)]);
  });

  it('dời nhiều lần: một buổi nghỉ, lý do theo giờ mới nhất; về lại ô cũ thì buổi nghỉ được gỡ', async () => {
    const id = await session();
    await patch(id, at(8, '19:00', '20:30')).expect(200);
    const to = at(9, '08:00', '09:30');
    await patch(id, to).expect(200);
    expect(await seen()).toEqual([off(movedTo(9, '08:00')), open(to)]);
    const back = at(7, '18:15', '19:45');
    await patch(id, back).expect(200);
    expect(await seen()).toEqual([open(back)]);
  });

  it('dời từ ô cố định này sang ô cố định khác rồi đi tiếp: mỗi ô bỏ trống một buổi nghỉ', async () => {
    const id = await session();
    const next = at(14, '18:00', '19:30');
    await patch(id, next).expect(200);
    const to = at(15, '08:00', '09:30');
    await patch(id, to).expect(200);
    expect(await seen()).toEqual([
      off(movedTo(15, '08:00')),
      off(movedTo(15, '08:00'), next),
      open(to),
    ]);
  });

  it('ô cũ còn buổi thường khác (kể cả đã nghỉ): không ghi thêm', async () => {
    const id = await session(at(7, '18:15', '19:30'));
    await session(SLOT, { status: 'cancelled', cancelReason: 'Nghỉ lễ' });
    const to = at(8, '19:00', '20:30');
    await patch(id, to).expect(200);
    expect(await seen()).toEqual([off('Nghỉ lễ'), open(to)]);
  });

  it('buổi ngoài lịch cố định, học bù, đổi ghi chú: không ghi gì', async () => {
    const outside = await session(at(8, '18:00', '19:30'));
    const makeup = await session(at(7, '18:00', '19:00'), { type: 'makeup' });
    await patch(outside, at(9, '18:00', '19:30')).expect(200);
    await patch(makeup, at(10, '18:00', '19:30')).expect(200);
    const id = await session();
    await patch(id, { note: 'Mang vở', ...SLOT }).expect(200);
    expect(await m('Session').countDocuments()).toBe(3);
  });

  it('buổi đã nghỉ mà bị dời: ô cũ vẫn nghỉ với lý do cũ', async () => {
    const id = await session(SLOT, {
      status: 'cancelled',
      cancelReason: 'Nghỉ lễ',
    });
    const to = at(8, '19:00', '20:30');
    await patch(id, to).expect(200);
    expect(await seen()).toEqual([off('Nghỉ lễ'), off('Nghỉ lễ', to)]);
  });

  it('GV dời: ô cũ chỉ nghỉ khi admin duyệt; không duyệt thì buổi về lại ô cũ', async () => {
    const to = at(8, '19:00', '20:30');
    const id = await session();
    await patch(id, to, gvToken).expect(200);
    expect(await seen()).toEqual([open(to, 'pending')]);
    await patch(id, { status: 'approved' }).expect(200);
    expect(await seen()).toEqual([off(movedTo(8, '19:00')), open(to)]);

    // GV dời tiếp: ô cũ vẫn nghỉ nhưng chưa hẹn giờ mới, vì giờ cũ đã bỏ và giờ mới chưa duyệt.
    const again = at(9, '19:00', '20:30');
    await patch(id, again, gvToken).expect(200);
    expect(await seen()).toEqual([
      off('Đã dời, đang chờ duyệt giờ mới'),
      open(again, 'pending'),
    ]);
    await patch(id, { status: 'approved' }).expect(200);
    expect(await seen()).toEqual([off(movedTo(9, '19:00')), open(again)]);

    const slot14 = at(14, '18:00', '19:30');
    const other = await session(slot14);
    await patch(other, at(15, '19:00', '20:30'), gvToken).expect(200);
    await patch(other, {
      status: 'cancelled',
      cancelReason: 'Hết phòng',
    }).expect(200);
    expect(
      (await seen()).filter(([start]: string[]) => start >= slot14.startTime),
    ).toEqual([open(slot14)]);
  });

  it('dời lỗi: buổi vẫn ở ô cũ và không có buổi nghỉ', async () => {
    const id = await session();
    const busy = at(8, '19:00', '20:30');
    await session(busy);
    // Trùng ô buổi thường của lớp: bị chặn trước khi ghi gì.
    await patch(id, busy).expect(409);
    expect(await seen()).toEqual([open(SLOT), open(busy)]);
    // Lỗi đúng ở câu dời.
    const to = at(9, '19:00', '20:30');
    jest.spyOn(m('Session'), 'findOneAndUpdate').mockImplementationOnce(
      () =>
        ({
          exec: () => Promise.reject(new Error('mất kết nối')),
        }) as never,
    );
    await patch(id, to).expect(500);
    expect(await seen()).toEqual([open(SLOT), open(busy)]);
  });

  it('dừng ngay sau khi ghi buổi nghỉ: HS vẫn thấy buổi đang mở; dời lại thì mọi thứ đúng', async () => {
    const id = await session();
    await m('Session').create({
      classId: lop,
      ...SLOT,
      status: 'cancelled',
      cancelReason: movedTo(8, '19:00'),
      oldSlotOf: id,
    });
    expect(await seen()).toContainEqual(open(SLOT));
    const to = at(9, '19:00', '20:30');
    await patch(id, to).expect(200);
    expect(await seen()).toEqual([off(movedTo(9, '19:00')), open(to)]);
  });

  it('nhiều người dời cùng lúc: một buổi nghỉ, lý do khớp giờ cuối cùng', async () => {
    const id = await session();
    const res = await Promise.all(
      [8, 9, 10, 11].map((n) =>
        patch(id, at(n, '19:00', '20:30')).then((r) => r.status),
      ),
    );
    expect(res).toEqual([200, 200, 200, 200]);
    const final = (await m('Session').findById(id).lean<any>()).startTime;
    expect(await seen()).toEqual([
      off(`Đã dời sang 19:00 ngày ${formatVnDate(final)}`),
      [final.toISOString(), 'approved', null],
    ]);
  });

  /** Chạy `change` ngay trước câu ghi của lần sửa buổi kế tiếp. */
  const justBeforeWrite = (change: () => PromiseLike<unknown>) => {
    const Session = m('Session');
    const real = Session.findOneAndUpdate.bind(Session) as any;
    jest.spyOn(Session, 'findOneAndUpdate').mockImplementationOnce(((
      ...args: any[]
    ) => ({
      exec: async () => {
        await change();
        return real(...args).exec();
      },
    })) as never);
  };

  it.each(['admin', 'giáo viên'])(
    'vừa được báo nghỉ đúng lúc %s đang dời: buổi vẫn nghỉ, không sống lại',
    async (who) => {
      const id = await session();
      justBeforeWrite(() =>
        m('Session').updateOne(
          { _id: id },
          { status: 'cancelled', cancelReason: 'Mất điện' },
        ),
      );
      const to = at(8, '19:00', '20:30');
      const res = await patch(id, to, who === 'admin' ? admin : gvToken);
      expect([res.status, res.body.status]).toEqual([200, 'cancelled']);
      expect(await seen()).toEqual([off('Mất điện'), off('Mất điện', to)]);
      expect(await pointer(await oldSlot())).toBeNull();
    },
  );

  it('chỉ sửa giờ kết thúc đúng lúc buổi bị dời sang ngày khác: không ghi giờ ngược', async () => {
    const id = await session();
    const to = at(8, '19:00', '20:30');
    justBeforeWrite(() => m('Session').updateOne({ _id: id }, to));
    await patch(id, { endTime: at(7, '18:00', '20:00').endTime }).expect(400);
    expect(await seen()).toEqual([open(to)]);
  });

  it('buổi bị lưu trữ đúng lúc đang dời: 409, ô cũ vẫn có buổi nghỉ', async () => {
    const id = await session();
    justBeforeWrite(() =>
      call('post', `/sessions/${id}/archive`, {}).expect(200),
    );
    const res = await patch(id, at(8, '19:00', '20:30'));
    expect([res.status, res.body.code]).toEqual([409, 'RECORD_ARCHIVED']);
    expect(await seen()).toEqual([off('')]);
  });

  it('buổi bị đổi liên tục trong lúc sửa: 409 SESSION_BUSY, không ghi gì', async () => {
    const id = await session();
    jest
      .spyOn(m('Session'), 'findOneAndUpdate')
      .mockImplementation(
        () => ({ exec: () => Promise.resolve(null) }) as never,
      );
    const res = await patch(id, at(8, '19:00', '20:30'));
    expect([res.status, res.body.code]).toEqual([409, 'SESSION_BUSY']);
    jest.restoreAllMocks();
    expect(await seen()).toEqual([open(SLOT)]);
  });

  it.each(['archive', 'delete'])(
    'buổi vừa bị dời đúng lúc đang %s: 409, buổi giữ nguyên',
    async (how) => {
      // Lúc kiểm, buổi nằm ngoài lịch cố định; lúc ghi thì đã được dời vào ô cố định.
      const id = await session(at(8, '08:00', '09:00'));
      const archive = app.get(ArchiveService) as any;
      const check = archive.assertRemovable.bind(archive);
      jest
        .spyOn(archive, 'assertRemovable')
        .mockImplementationOnce(async (...args: unknown[]) => {
          await check(...args);
          await m('Session').updateOne({ _id: id }, SLOT);
        });
      const res = await (how === 'archive'
        ? call('post', `/sessions/${id}/archive`, {})
        : call('delete', `/sessions/${id}`));
      expect([res.status, res.body.code]).toEqual([409, 'ALREADY_ARCHIVED']);
      expect(await seen()).toEqual([open(SLOT)]);
    },
  );

  it('đổi lý do nghỉ của buổi đã dời: ô cũ đổi theo', async () => {
    const id = await session();
    await patch(id, at(8, '19:00', '20:30')).expect(200);
    await cancel(id, 'Hết phòng');
    await cancel(id, 'GV ốm');
    expect((await seen())[0]).toEqual(off('GV ốm'));
  });

  describe('lớp có 2 ca liền nhau (18:00-19:30, 19:30-21:00)', () => {
    const first = at(7, '18:00', '19:30');
    const second = at(7, '19:30', '21:00');
    const away = at(8, '08:00', '09:30');
    const starts = async () =>
      (await oldSlots()).map((s) => s.startTime.toISOString());
    const fixedStart = async (id: string) =>
      (await call('get', `/sessions/${id}`)).body.fixedStart;

    beforeEach(() =>
      m('ClassEntity').updateOne(
        { _id: lop },
        {
          schedule: [
            ['18:00', '19:30'],
            ['19:30', '21:00'],
          ].map(([startTime, endTime]) => ({
            dayOfWeek: vnDayOfWeek(today),
            startTime,
            endTime,
          })),
        },
      ),
    );

    it.each([
      ['ca sau dời sớm 10 phút', second, at(7, '19:20', '20:50')],
      ['ca đầu dời lấn hơn nửa ca sau', first, at(7, '18:50', '20:20')],
    ])(
      '%s, rồi dời sang ngày khác: chỉ ô của nó nghỉ',
      async (_, own, shifted) => {
        const id = await session(own);
        await patch(id, shifted).expect(200);
        expect(await starts()).toEqual([]);
        expect(await fixedStart(id)).toBe(own.startTime);
        await patch(id, away).expect(200);
        expect(await starts()).toEqual([own.startTime]);
        expect(await fixedStart(id)).toBeNull();
        // Dời về lệch giờ trong ô cũ: vẫn là buổi của ô đó.
        await patch(id, shifted).expect(200);
        expect(await starts()).toEqual([]);
        expect(await fixedStart(id)).toBe(own.startTime);
        await patch(id, own).expect(200);
        expect(await fixedStart(id)).toBeNull();
      },
    );

    it('GV xin dời rồi xin dời về lệch giờ khi chưa duyệt: vẫn là buổi của ô cũ', async () => {
      const id = await session(first);
      await patch(id, away, gvToken).expect(200);
      await patch(id, at(7, '18:50', '20:20'), gvToken).expect(200);
      expect(await fixedStart(id)).toBe(first.startTime);
    });

    it('buổi dời hẳn sang ca sau rồi lấn lại ca đầu vài phút: ca đầu vẫn nghỉ', async () => {
      const id = await session(first);
      await patch(id, second).expect(200);
      await patch(id, at(7, '19:20', '20:50')).expect(200);
      expect(await starts()).toEqual([first.startTime]);
      expect(await fixedStart(id)).toBe(second.startTime);
    });

    it('buổi kế bên lấn sang vài phút không giữ hộ ô: ô bỏ trống vẫn có buổi nghỉ, không xoá được', async () => {
      const neighbour = await session(at(7, '18:10', '19:40'), {
        status: 'cancelled',
      });
      const id = await session(second);
      await patch(id, away).expect(200);
      expect(await starts()).toEqual([second.startTime]);
      const res = await call('delete', `/sessions/${await oldSlot()}`);
      expect(res.body.code).toBe('SESSION_IN_FIXED_SCHEDULE');
      expect((await m('Session').findById(neighbour).lean<any>()).status).toBe(
        'cancelled',
      );
    });

    it('buổi trùm cả 2 ca dời đi: cả 2 ô nghỉ', async () => {
      const id = await session(at(7, '18:00', '21:00'));
      await patch(id, away).expect(200);
      expect(await starts()).toEqual([first.startTime, second.startTime]);
    });
  });

  it('yêu cầu khác gỡ nhầm buổi nghỉ vì đọc phải giờ cũ: ô cũ vẫn có buổi nghỉ', async () => {
    const to = at(8, '19:00', '20:30');
    const Session = m('Session');
    // Gỡ ngay sau khi buổi được dời: bên dời ghi lại.
    let id = await session();
    const real = Session.findOneAndUpdate.bind(Session) as any;
    jest.spyOn(Session, 'findOneAndUpdate').mockImplementationOnce(((
      ...args: any[]
    ) => ({
      exec: async () => {
        const updated = await real(...args).exec();
        await Session.deleteMany({ oldSlotOf: id });
        return updated;
      },
    })) as never);
    await patch(id, to).expect(200);
    expect(await seen()).toEqual([off(movedTo(8, '19:00')), open(to)]);

    // Buổi bị dời ngay trước câu gỡ: bên gỡ đọc lại rồi ghi lại.
    await m('Session').deleteMany({});
    id = await session();
    await session(SLOT, {
      status: 'cancelled',
      oldSlotOf: id,
      cancelReason: 'x',
    });
    const remove = Session.collection.findOneAndDelete.bind(
      Session.collection,
    ) as any;
    jest
      .spyOn(Session.collection, 'findOneAndDelete')
      .mockImplementationOnce((async (...args: any[]) => {
        await Session.updateOne({ _id: id }, to);
        return remove(...args);
      }) as never);
    await syncMovedSlots(Session, id);
    expect(await seen()).toEqual([off(movedTo(8, '19:00')), open(to)]);
    expect(await pointer(await oldSlot())).toBe(id);
  });

  describe('khôi phục ô cũ', () => {
    const to = at(8, '19:00', '20:30');
    const moved = async () => {
      const id = await session();
      await patch(id, to).expect(200);
      return { id, old: await oldSlot() };
    };
    const refused = (id: string, when: string) => ({
      statusCode: 409,
      code: 'SESSION_MOVED',
      message: `Buổi này đã dời sang ${when}. Hãy dời buổi đó về.`,
      movedToSessionId: id,
    });
    const when = (n: number) => `19:00 ngày ${formatVnDate(day(n))}`;

    it('buổi đã dời còn mở: 409 SESSION_MOVED, không đổi gì; dời lần 2 thì báo giờ mới nhất', async () => {
      const { id, old } = await moved();
      expect(await pointer(old)).toBe(id);
      for (const body of [
        { status: 'approved' },
        { status: 'pending' },
        { status: 'approved', ...at(10, '08:00', '09:00') },
      ]) {
        const res = await reopen(old, body);
        expect(res.status).toBe(409);
        expect(res.body).toEqual(refused(id, when(8)));
      }
      expect(await seen()).toEqual([off(movedTo(8, '19:00')), open(to)]);

      const again = at(9, '19:00', '20:30');
      await patch(id, again).expect(200);
      expect((await reopen(old)).body).toEqual(refused(id, when(9)));
      expect(await pointer(old)).toBe(id);
      expect(await seen()).toEqual([off(movedTo(9, '19:00')), open(again)]);
      // Làm theo câu báo: dời buổi đó về thì ô cũ học lại, không còn buổi nghỉ.
      await patch(id, SLOT).expect(200);
      expect(await seen()).toEqual([open(SLOT)]);
    });

    it('buổi đã dời đang chờ duyệt giờ mới cũng là còn mở', async () => {
      const { id, old } = await moved();
      await patch(id, at(9, '19:00', '20:30'), gvToken).expect(200);
      expect(await pointer(old)).toBe(id);
      expect((await reopen(old)).body).toEqual(
        refused(id, `${when(9)} (đang chờ duyệt)`),
      );
      // Không duyệt: buổi về giờ đã duyệt gần nhất, vẫn là đã dời khỏi ô cũ.
      await cancel(id);
      expect(await pointer(old)).toBe(id);
      expect((await reopen(old)).body).toEqual(refused(id, when(8)));
      expect(await seen()).toEqual([off(movedTo(8, '19:00')), open(to)]);
    });

    it('buổi đã dời bị nghỉ: khôi phục được, thành buổi thật và không còn đi theo buổi đã dời', async () => {
      const { id, old } = await moved();
      await cancel(id);
      expect(await pointer(old)).toBeNull();
      expect(await seen()).toEqual([off('Hết phòng'), off('Hết phòng', to)]);
      const res = await reopen(old);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ _id: old, status: 'approved' });
      await cancel(old, 'GV ốm');
      await reopen(id).expect(200);
      expect((await seen())[0]).toEqual(off('GV ốm'));
      expect(await pointer(old)).toBeNull();
    });

    it('buổi đã dời mở lại trước khi khôi phục ô cũ: lại bị chặn', async () => {
      const { id, old } = await moved();
      await cancel(id);
      await reopen(id).expect(200);
      expect(await pointer(old)).toBe(id);
      expect((await reopen(old)).body).toEqual(refused(id, when(8)));
      expect((await seen())[0]).toEqual(off(movedTo(8, '19:00')));
    });

    it('ô cũ đã khôi phục: không mở lại được buổi đã dời, cho nghỉ một bên thì mở được bên kia', async () => {
      const { id, old } = await moved();
      await cancel(id);
      await reopen(old).expect(200);
      for (const body of [
        { status: 'approved' },
        { status: 'approved', ...at(9, '08:00', '09:00') },
      ]) {
        const res = await reopen(id, body);
        expect(res.status).toBe(409);
        expect(res.body).toEqual({
          statusCode: 409,
          code: 'SESSION_OLD_SLOT_RESTORED',
          message: `Buổi này đã được xếp học lại lúc 18:00 ngày ${formatVnDate(day(7))}. Hãy cho nghỉ buổi đó trước khi mở lại buổi này.`,
          sessionId: old,
        });
      }
      const statuses = async () =>
        (await seen()).map(([start, status]: string[]) => [start, status]);
      expect(await statuses()).toEqual([
        [SLOT.startTime, 'approved'],
        [to.startTime, 'cancelled'],
      ]);
      // Ghi chú, lý do nghỉ vẫn sửa được.
      await patch(id, { note: 'x' }).expect(200);

      await cancel(old, 'GV ốm');
      await reopen(id).expect(200);
      const res = await reopen(old);
      expect(res.status).toBe(409);
      expect(res.body).toEqual(refused(id, when(8)));
      expect(await statuses()).toEqual([
        [SLOT.startTime, 'cancelled'],
        [to.startTime, 'approved'],
      ]);
    });

    it('ô cũ đã khôi phục: POST restore của một trong hai buổi cũng không làm học cả hai giờ', async () => {
      const { id, old } = await moved();
      await call('post', `/sessions/${id}/archive`, {}).expect(200);
      await reopen(old).expect(200);
      let res = await call('post', `/sessions/${id}/restore`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('SESSION_OLD_SLOT_RESTORED');

      await m('ClassEntity').updateOne({ _id: lop }, { schedule: [] });
      await call('post', `/sessions/${old}/archive`, {}).expect(200);
      await call('post', `/sessions/${id}/restore`).expect(200);
      res = await call('post', `/sessions/${old}/restore`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('SESSION_MOVED');
    });

    it.each(['archive', 'delete'])(
      'buổi đã dời không còn (%s): khôi phục được',
      async (how) => {
        const { id, old } = await moved();
        await (
          how === 'archive'
            ? call('post', `/sessions/${id}/archive`, {})
            : call('delete', `/sessions/${id}`)
        ).expect(200);
        expect(await pointer(old)).toBeNull();
        await reopen(old).expect(200);
      },
    );

    it('khôi phục được thì vẫn kiểm trùng giờ lớp và trùng lịch GV', async () => {
      const { id, old } = await moved();
      await cancel(id);
      const same = await session();
      let res = await reopen(old);
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/Lớp đã có buổi học thường/);

      await m('Session').deleteOne({ _id: same });
      const other = await m('ClassEntity').create({
        name: 'Lý',
        status: 'active',
        teacherId: gv,
      });
      await session(at(7, '19:00', '20:00'), { classId: other._id });
      res = await reopen(old);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('TEACHER_CONFLICT');
    });

    it('ô cũ đã lưu trữ: POST restore cũng bị chặn khi buổi đã dời còn mở', async () => {
      const { id, old } = await moved();
      // Lịch lớp đổi thì ô cũ không còn thuộc lịch cố định, lưu trữ được.
      await m('ClassEntity').updateOne({ _id: lop }, { schedule: [] });
      await call('post', `/sessions/${old}/archive`, {}).expect(200);
      const res = await call('post', `/sessions/${old}/restore`);
      expect(res.status).toBe(409);
      expect(res.body).toEqual(refused(id, when(8)));

      await cancel(id);
      await call('post', `/sessions/${old}/restore`).expect(200);
      expect(await pointer(old)).toBeNull();
      await reopen(old).expect(200);
    });

    it('buổi đã dời nghỉ theo đường khác (nghỉ buổi này, học bù, lưu trữ lớp): ô cũ theo kịp', async () => {
      const onSlot = at(14, '18:00', '19:30');
      const id = await session();
      await patch(id, onSlot).expect(200);
      const old = await oldSlot();
      await call('post', '/sessions/skip-occurrence', {
        classId: lop,
        date: day(14),
        startTime: '18:00',
        reason: 'Nghỉ lễ',
      }).expect(201);
      expect(await pointer(old)).toBeNull();
      expect((await seen())[0]).toEqual(off('Nghỉ lễ'));

      await reopen(id).expect(200);
      expect(await pointer(old)).toBe(id);
      const bu = at(16, '08:00', '09:30');
      await call('post', `/sessions/${id}/cancel-and-makeup`, {
        makeupStartTime: bu.startTime,
        makeupEndTime: bu.endTime,
        reason: 'GV bận',
      }).expect(201);
      expect(await pointer(old)).toBeNull();
      expect((await seen())[0]).toEqual(off('GV bận'));

      await reopen(id).expect(200);
      expect(await pointer(old)).toBe(id);
      await call('post', `/classes/${lop}/archive`, {}).expect(200);
      expect(await pointer(old)).toBeNull();
    });

    it('buổi nghỉ ở ô cũ: không dời, không đổi lớp được khi buổi thật còn mở', async () => {
      const { id, old } = await moved();
      const other = await m('ClassEntity').create({
        name: 'Lý',
        status: 'active',
        teacherId: gv,
      });
      for (const body of [
        at(10, '08:00', '09:00'),
        { classId: String(other._id) },
      ]) {
        expect((await patch(old, body)).body).toEqual(refused(id, when(8)));
      }
      await patch(old, { note: 'Đã báo phụ huynh' }).expect(200);
      await cancel(id);
      await patch(old, at(10, '08:00', '09:00')).expect(200);
    });

    it('buổi nghỉ ở ô cũ đã dời đi, rồi buổi thật mở lại: ô vẫn không khôi phục được', async () => {
      const { id, old } = await moved();
      await cancel(id);
      await patch(old, at(10, '08:00', '09:00')).expect(200);
      await reopen(id).expect(200);
      const slot = (await oldSlots())[0];
      expect(String(slot._id)).not.toBe(old);
      expect(slot.startTime.toISOString()).toBe(SLOT.startTime);
      expect((await reopen(String(slot._id))).body).toEqual(
        refused(id, when(8)),
      );
    });
  });

  it('buổi đã dời bị lưu trữ hoặc xoá: ô cũ vẫn nghỉ nhưng không hẹn giờ; khôi phục thì hẹn lại', async () => {
    const id = await session();
    const to = at(8, '19:00', '20:30');
    await patch(id, to).expect(200);
    await call('post', `/sessions/${id}/archive`, {}).expect(200);
    expect(await seen()).toEqual([off('')]);
    await call('post', `/sessions/${id}/restore`).expect(200);
    expect(await seen()).toEqual([off(movedTo(8, '19:00')), open(to)]);
    expect((await call('delete', `/sessions/${id}`)).body).toEqual({
      deleted: true,
    });
    expect(await seen()).toEqual([off('')]);
  });

  it('buổi nghỉ không tính chuyên cần, không bị đánh vắng tự động', async () => {
    const id = await session(at(-7, '18:00', '19:30'));
    await m('Attendance').create({
      sessionId: id,
      studentId: hs,
      status: 'present',
    });
    await patch(id, at(-6, '18:00', '19:30')).expect(200);
    await app.get(AttendanceService).runAttendanceScan();
    expect(
      (await call('get', `/attendance/statistics?studentId=${hs}`)).body,
    ).toMatchObject({ present: 1, absent: 0, total: 1 });
    expect(await m('Attendance').countDocuments()).toBe(1);
  });
});
