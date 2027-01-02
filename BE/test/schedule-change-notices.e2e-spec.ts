/** NTF-21: báo học sinh, phụ huynh, giáo viên khi đổi lịch một buổi hoặc lịch cố định của lớp. */
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AppValidationPipe } from '../src/common/validation';
import { NotificationsService } from '../src/notifications/notifications.service';
import { PushService, pushRouteFor } from '../src/push/push.service';
import { formatVnDate, vnDateTime } from '../src/utils/vn-time';

type Json = any;
const THU = '2099-01-15';
const SAT = '2099-01-17';
const times = (day: string, from: string, to: string) => ({
  startTime: vnDateTime(day, from).toISOString(),
  endTime: vnDateTime(day, to).toISOString(),
});
const slot = (dayOfWeek: number, room = '201') => ({
  dayOfWeek,
  startTime: '18:00',
  endTime: '19:30',
  room,
});

describe('NTF-21: báo đổi lịch (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const id: Record<string, string> = {};
  let toan: string;

  const m = (name: string) => app.get<Model<any>>(getModelToken(name));
  const send = async (
    who: string,
    method: 'get' | 'patch',
    path: string,
    body?: object,
  ): Promise<{ status: number; body: Json }> => {
    const agent = request(app.getHttpServer());
    const key = jwt.sign({ sub: id[who] }, 'test-secret', { expiresIn: '1h' });
    return agent[method](path).auth(key, { type: 'bearer' }).send(body);
  };
  const session = async (extra: Json = {}) =>
    String(
      (
        await m('Session').create({
          classId: toan,
          teacherId: id.gv,
          status: 'approved',
          type: 'regular',
          room: '201',
          ...times(THU, '18:00', '19:30'),
          ...extra,
        })
      )._id,
    );
  const patch = async (who: string, sid: string, body: object) => {
    const res = await send(who, 'patch', `/sessions/${sid}`, body);
    expect(res.status).toBe(200);
  };
  /** Người nhận -> số thông báo có tiêu đề này. */
  const received = async (title: string): Promise<Record<string, number>> => {
    const names = Object.fromEntries(
      Object.entries(id).map(([k, v]) => [v, k]),
    );
    const out: Record<string, number> = {};
    for (const n of await m('Notification').find({ title }).lean<Json[]>()) {
      const name = names[String(n.userId)];
      out[name] = (out[name] ?? 0) + 1;
    }
    return out;
  };
  const clear = () => m('Notification').deleteMany({});
  const MOVED = 'Đổi lịch học';
  const FIXED = 'Đổi lịch học cố định';
  const FAMILY = { an: 1, binh: 1, ph: 2 };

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
    await Promise.all(['Notification', 'Session'].map((n) => m(n).init()));
    for (const [name, role] of [
      ['admin', 'admin'],
      ['gv', 'teacher'],
      ['thay', 'teacher'],
      ['an', 'student'],
      ['binh', 'student'],
      ['ngoai', 'student'],
      ['ph', 'parent'],
    ]) {
      const user = await m('User').create({
        name,
        email: `${name}@ntf21.test`,
        role,
        status: 'active',
        passwordHash: 'x',
        ...(name === 'ph' ? { childrenIds: [id.an, id.binh] } : {}),
      });
      id[name] = String(user._id);
    }
  }, 60000);
  beforeEach(async () => {
    await Promise.all(
      ['Session', 'Notification', 'ClassEntity'].map((n) =>
        m(n).deleteMany({}),
      ),
    );
    toan = String(
      (
        await m('ClassEntity').create({
          name: 'Lớp Demo 1',
          status: 'active',
          teacherId: id.gv,
          studentIds: [id.an, id.binh],
          schedule: [slot(2), slot(4)],
        })
      )._id,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  describe('dời một buổi', () => {
    it('admin dời: HS, PH theo từng con và GV của buổi; đúng nội dung', async () => {
      const sid = await session({ teacherId: id.thay });
      await patch('admin', sid, times(SAT, '08:00', '09:30'));
      expect(await received(MOVED)).toEqual({ ...FAMILY, thay: 1 });
      const rows = await m('Notification')
        .find({ userId: id.ph })
        .lean<Json[]>();
      expect(rows.map((r) => String(r.studentId)).sort()).toEqual(
        [id.an, id.binh].sort(),
      );
      expect(rows[0]).toMatchObject({
        body: 'Lớp Demo 1. Buổi thứ năm 15/01 lúc 18:00 chuyển sang thứ bảy 17/01 lúc 08:00. Phòng 201.',
        link: `/(tabs)/schedule?date=${SAT}`,
        read: false,
      });
    });

    it('dời sang 06:00 sáng, còn là hôm trước theo giờ UTC: link lưu và link push đều ghi ngày mới theo giờ Việt Nam', async () => {
      const enqueue = jest.spyOn(app.get(PushService), 'enqueue');
      const sid = await session();
      const to = times(SAT, '06:00', '07:30');
      expect(to.startTime.slice(0, 10)).not.toBe(SAT);
      await patch('admin', sid, to);
      const link = `/(tabs)/schedule?date=${SAT}`;
      const notes = await m('Notification').find().lean<Json[]>();
      expect(notes.map((n) => n.link)).toEqual(Array(5).fill(link));
      const pushed = enqueue.mock.calls.flatMap(([list]) => list as Json[]);
      expect(pushed.map((n) => pushRouteFor(n))).toEqual(Array(5).fill(link));
    });

    it('dời tiếp, dời về rồi dời lại: lần nào cũng báo; gửi lại đúng giờ cũ hoặc chỉ sửa ghi chú, phòng thì không', async () => {
      const sid = await session();
      for (const [i, to] of [
        times(SAT, '08:00', '09:30'),
        times(THU, '18:00', '19:30'),
        times(SAT, '08:00', '09:30'),
      ].entries()) {
        await patch('admin', sid, to);
        expect((await received(MOVED)).an).toBe(i + 1);
      }
      await clear();
      await patch('admin', sid, times(SAT, '08:00', '09:30'));
      await patch('admin', sid, { note: 'Mang máy tính', room: '305' });
      expect(await received(MOVED)).toEqual({});
    });

    it('hai admin cùng dời tới một giờ: báo một lần', async () => {
      const sid = await session();
      await Promise.all(
        [1, 2, 3].map(() => patch('admin', sid, times(SAT, '08:00', '09:30'))),
      );
      expect(await received(MOVED)).toEqual({ ...FAMILY, gv: 1 });
    });

    it('GV xin dời: chờ duyệt thì HS, PH chưa biết; duyệt thì báo, GV chỉ nhận kết quả', async () => {
      const sid = await session();
      await patch('gv', sid, times(SAT, '08:00', '09:30'));
      expect(await received(MOVED)).toEqual({});
      expect(
        (await send('admin', 'get', `/sessions/${sid}/notify-preview`)).body,
      ).toEqual({
        total: 3,
        students: 2,
        parents: 1,
        teachers: 0,
      });
      await patch('admin', sid, { status: 'approved' });
      expect(await received(MOVED)).toEqual(FAMILY);
      expect(await received('Yêu cầu dời buổi đã được duyệt')).toEqual({
        gv: 1,
      });
      expect(
        (await m('Notification').findOne({ userId: id.an }).lean<Json>()).body,
      ).toContain(
        'Buổi thứ năm 15/01 lúc 18:00 chuyển sang thứ bảy 17/01 lúc 08:00.',
      );
    });

    it('yêu cầu dời bị từ chối: HS, PH không nhận gì', async () => {
      const sid = await session();
      await patch('gv', sid, times(SAT, '08:00', '09:30'));
      await patch('admin', sid, { status: 'cancelled' });
      expect(await received('Yêu cầu dời buổi không được duyệt')).toEqual({
        gv: 1,
      });
      expect(
        await m('Notification').countDocuments({ userId: { $ne: id.gv } }),
      ).toBe(0);
    });

    it('buổi bù đã báo rồi bị dời: "Đổi lịch học", không gửi lại "Lịch học bù"', async () => {
      const sid = await session({ type: 'makeup' });
      await patch('admin', sid, times(SAT, '08:00', '09:30'));
      expect(await received(MOVED)).toEqual({ ...FAMILY, gv: 1 });
      expect(await received('Lịch học bù')).toEqual({});
    });

    it('buổi chưa duyệt lần nào, buổi đã nghỉ, dời về quá khứ: không báo đổi lịch', async () => {
      const pending = await session({ status: 'pending' });
      await patch('admin', pending, times(SAT, '08:00', '09:30'));
      const off = await session({ status: 'cancelled' });
      await patch('admin', off, times(SAT, '14:00', '15:30'));
      const past = await session();
      await patch('admin', past, times('2026-12-01', '08:00', '09:30'));
      expect(await received(MOVED)).toEqual({});
      for (const sid of [pending, off]) {
        expect(
          (await send('admin', 'get', `/sessions/${sid}/notify-preview`)).body
            .total,
        ).toBe(0);
      }
    });

    it('gửi thông báo lỗi: vẫn dời được', async () => {
      const sid = await session();
      jest
        .spyOn(app.get(NotificationsService), 'createManyOnce')
        .mockRejectedValue(new Error('mất kết nối'));
      await patch('admin', sid, times(SAT, '08:00', '09:30'));
      expect((await m('Session').findById(sid).lean<Json>()).startTime).toEqual(
        vnDateTime(SAT, '08:00'),
      );
    });
  });

  describe('đổi lịch cố định', () => {
    const save = (body: object) =>
      send('admin', 'patch', `/classes/${toan}`, body);

    it('báo một lần cho HS, PH, GV của lớp; lưu lại y nguyên hoặc sửa chỗ khác thì không', async () => {
      const schedule = [slot(1), slot(3)];
      const res = await save({ schedule });
      expect(res.status).toBe(200);
      expect(res.body.schedule).toHaveLength(2);
      expect(res.body.teacherId.name).toBe('gv');
      expect(await received(FIXED)).toEqual({ ...FAMILY, gv: 1 });
      const note = await m('Notification')
        .findOne({ userId: id.an })
        .lean<Json>();
      expect(note).toMatchObject({
        body: `Lớp Demo 1. Từ ${formatVnDate(new Date())} học thứ hai, thứ tư lúc 18:00 (trước là thứ ba, thứ năm lúc 18:00). Phòng 201.`,
        link: '/(tabs)/schedule',
      });
      expect(String(note.studentId)).toBe(id.an);

      await clear();
      await save({ schedule: [...schedule].reverse() });
      await save({ description: 'Mới' });
      expect(await received(FIXED)).toEqual({});
      // Chỉ đổi phòng cũng báo.
      await save({ schedule: [slot(1, '202'), slot(3, '202')] });
      expect(await received(FIXED)).toEqual({ ...FAMILY, gv: 1 });
    });

    it('xoá hết lịch rồi xếp lại: mỗi lần báo một lần', async () => {
      const bodies = async () =>
        (await m('Notification').find({ userId: id.an }).lean<Json[]>()).map(
          (n) => n.body,
        );
      const from = `Lớp Demo 1. Từ ${formatVnDate(new Date())}`;
      expect((await save({ schedule: [] })).status).toBe(200);
      await save({ schedule: [] });
      expect(await received(FIXED)).toEqual({ ...FAMILY, gv: 1 });
      expect(await bodies()).toEqual([
        `${from} lớp không còn lịch học cố định (trước là thứ ba, thứ năm lúc 18:00). Trung tâm sẽ báo lịch mới.`,
      ]);
      await clear();
      await save({ schedule: [slot(6)] });
      expect(await bodies()).toEqual([
        `${from} học thứ bảy lúc 18:00. Phòng 201.`,
      ]);
    });

    it('bấm lưu nhiều lần cùng lúc: báo một lần', async () => {
      const all = await Promise.all(
        [1, 2, 3, 4].map(() => save({ schedule: [slot(1)] })),
      );
      expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200]);
      expect(await received(FIXED)).toEqual({ ...FAMILY, gv: 1 });
    });

    it('lớp đã đóng hoặc lưu trữ: không báo; em vừa vào cùng lúc thì được báo', async () => {
      await m('ClassEntity').updateOne({ _id: toan }, { status: 'completed' });
      await save({ schedule: [slot(1)] });
      expect(await received(FIXED)).toEqual({});
      expect(
        (await send('admin', 'get', `/classes/${toan}/notify-preview`)).body,
      ).toEqual({ total: 0, students: 0, parents: 0, teachers: 0 });
      await m('ClassEntity').updateOne(
        { _id: toan },
        { status: 'active', archivedAt: new Date() },
      );
      expect(
        (await send('admin', 'get', `/classes/${toan}/notify-preview`)).body
          .total,
      ).toBe(0);
      await m('ClassEntity').updateOne({ _id: toan }, { archivedAt: null });
      await save({
        schedule: [slot(5)],
        studentIds: [id.an, id.binh, id.ngoai],
      });
      expect((await received(FIXED)).ngoai).toBe(1);
    });

    it('gửi thông báo lỗi: vẫn lưu được lịch', async () => {
      jest
        .spyOn(app.get(NotificationsService), 'createManyOnce')
        .mockRejectedValue(new Error('mất kết nối'));
      expect((await save({ schedule: [slot(1)] })).status).toBe(200);
      expect(
        (await m('ClassEntity').findById(toan).lean<Json>()).schedule,
      ).toMatchObject([{ dayOfWeek: 1 }]);
    });
  });

  it('notify-preview: đếm người, chỉ admin, id lạ thì 404', async () => {
    const sid = await session();
    const people = { total: 4, students: 2, parents: 1, teachers: 1 };
    for (const path of [
      `/sessions/${sid}/notify-preview`,
      `/classes/${toan}/notify-preview`,
    ]) {
      expect((await send('admin', 'get', path)).body).toEqual(people);
      for (const who of ['gv', 'an', 'ph']) {
        expect((await send(who, 'get', path)).status).toBe(403);
      }
    }
    for (const path of [
      '/sessions/x',
      '/classes/x',
      `/sessions/${toan}`,
      `/classes/${sid}`,
    ]) {
      expect(
        (await send('admin', 'get', `${path}/notify-preview`)).status,
      ).toBe(404);
    }
  });
});
