/**
 * CLS-09: trùng lịch giáo viên với lịch cố định của lớp, khi ô đó chưa có buổi thật.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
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

const today = vnDateKey(new Date());
const day = (n: number) => addDaysToDateKey(today, n);
const at = (n: number, from: string, to: string) => ({
  startTime: vnDateTime(day(n), from).toISOString(),
  endTime: vnDateTime(day(n), to).toISOString(),
});
/** Lịch cố định rơi vào ngày thứ `n` kể từ hôm nay, lặp hằng tuần. */
const weekly = (n: number, startTime: string, endTime: string) => ({
  dayOfWeek: vnDayOfWeek(day(n)),
  startTime,
  endTime,
});

describe('CLS-09: trùng lịch giáo viên với lịch cố định (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let admin: string;
  let gvToken: string;
  let gv: string;
  let gv2: string;
  /** Lớp của gv, học 18:00–19:30 hằng tuần vào ngày 3, 10, 17... Chưa có buổi nào. */
  let toan: string;
  /** Lớp khác của gv, không có lịch cố định. */
  let ly: string;
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const call = (
    method: 'get' | 'post' | 'patch',
    url: string,
    body?: object,
    token = admin,
  ) => {
    const http = request(app.getHttpServer());
    const req = http[method](url).set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  const user = async (key: string, role: string) =>
    String(
      (
        await m('User').create({
          name: key,
          email: `${key}@fs.test`,
          role,
          status: 'active',
          passwordHash: await bcrypt.hash('Test123!', 4),
        })
      )._id,
    );
  const login = async (key: string) =>
    (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: `${key}@fs.test`, password: 'Test123!' })
    ).body.accessToken as string;
  const cls = async (name: string, teacherId?: string, extra: object = {}) =>
    String((await m('ClassEntity').create({ name, teacherId, ...extra }))._id);
  const session = async (
    classId: string,
    time: { startTime: string; endTime: string },
    extra: object = {},
  ) =>
    String(
      (
        await m('Session').create({
          classId,
          ...time,
          status: 'approved',
          ...extra,
        })
      )._id,
    );
  const setClass = (id: string, set: object) =>
    m('ClassEntity').updateOne({ _id: id }, set);
  const count = () => m('Session').countDocuments();
  const create = (
    time: { startTime: string; endTime: string },
    extra: object = {},
    token = admin,
  ) => call('post', '/sessions', { classId: ly, ...time, ...extra }, token);
  /** Mỗi phần tử: [tên lớp, id buổi thật hoặc null nếu là ô cố định, giờ bắt đầu]. */
  const expectConflict = (
    res: request.Response,
    list: Array<[string, string | null, { startTime: string }]>,
  ) => {
    expect([res.status, res.body.code]).toEqual([409, 'TEACHER_CONFLICT']);
    expect(
      res.body.conflicts.map((c: any) => [
        c.className,
        c.sessionId,
        c.startTime,
      ]),
    ).toEqual(list.map(([name, id, time]) => [name, id, time.startTime]));
  };
  const SLOT = at(3, '18:00', '19:30');
  const OVER = at(3, '19:00', '20:30');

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
    gv2 = await user('gv2', 'teacher');
    admin = await login('admin');
    gvToken = await login('gv');
  });
  beforeEach(async () => {
    await m('Session').deleteMany({});
    await m('ClassEntity').deleteMany({});
    toan = await cls('Toán', gv, { schedule: [weekly(3, '18:00', '19:30')] });
    ly = await cls('Lý', gv);
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('buổi học', () => {
    it('tạo buổi trùng ô cố định chưa có buổi => 409 đúng dạng cũ, không ghi gì', async () => {
      for (const token of [admin, gvToken]) {
        const res = await create(OVER, {}, token);
        expectConflict(res, [['Toán', null, SLOT]]);
        expect(res.body.message).toBe(
          `Giáo viên đã có buổi dạy trùng giờ: Toán 18:00–19:30 ngày ${formatVnDate(day(3))}.`,
        );
        expect(res.body.conflicts[0]).toEqual({
          requestedStart: OVER.startTime,
          requestedEnd: OVER.endTime,
          sessionId: null,
          classId: toan,
          className: 'Toán',
          ...SLOT,
        });
      }
      expect(await count()).toBe(0);
    });

    it('trùng cả ô cố định lẫn buổi thật: báo cả hai, buổi sớm hơn trước', async () => {
      const later = await session(ly, at(3, '20:00', '21:00'));
      expectConflict(await create(OVER), [
        ['Toán', null, SLOT],
        ['Lý', later, at(3, '20:00', '21:00')],
      ]);
    });

    it('chạm giờ, khác ngày, hoặc GV khác dạy thì không trùng', async () => {
      await create(at(3, '19:30', '21:00')).expect(201);
      await create(at(3, '16:30', '18:00')).expect(201);
      await create(at(4, '18:00', '19:30')).expect(201);
      await create(OVER, { teacherId: gv2 }).expect(201);
    });

    it.each<[string, () => object]>([
      ['ngừng hoạt động', () => ({ status: 'inactive' })],
      ['đã kết thúc', () => ({ status: 'completed' })],
      ['đã lưu trữ', () => ({ archivedAt: new Date() })],
      ['chưa khai giảng', () => ({ startDate: vnDateTime(day(4)) })],
      ['đã bế giảng', () => ({ endDate: vnDateTime(day(2)) })],
    ])('lớp %s: ô cố định không tính là bận', async (_, set) => {
      await setClass(toan, set());
      await create(OVER).expect(201);
    });

    it('khoảng ngày của lớp tính cả ngày đầu và ngày cuối', async () => {
      await setClass(toan, {
        startDate: vnDateTime(day(3)),
        endDate: vnDateTime(day(3)),
      });
      expectConflict(await create(OVER), [['Toán', null, SLOT]]);
      await create(at(10, '18:00', '19:30')).expect(201);
    });

    it('có buổi thật thì theo buổi thật: đã nghỉ thì rảnh, đã dời thì tính giờ mới, dạy thay tính cho người thay', async () => {
      await session(toan, SLOT, { status: 'cancelled' });
      await create(OVER).expect(201);

      // Xê dịch trong ô: rảnh từ 18:00 tới 18:30, bận tới 20:00.
      const shifted = await session(toan, at(10, '18:30', '20:00'));
      await create(at(10, '17:30', '18:30')).expect(201);
      expectConflict(await create(at(10, '19:30', '21:00')), [
        ['Toán', shifted, at(10, '18:30', '20:00')],
      ]);

      // Dời hẳn sang hôm sau bằng API.
      const moved = await session(toan, at(17, '18:00', '19:30'));
      await call(
        'patch',
        `/sessions/${moved}`,
        at(18, '08:00', '09:30'),
      ).expect(200);
      await create(at(17, '18:00', '19:30')).expect(201);
      expectConflict(await create(at(18, '08:00', '09:30')), [
        ['Toán', moved, at(18, '08:00', '09:30')],
      ]);

      const cover = await session(toan, at(24, '18:00', '19:30'), {
        teacherId: gv2,
      });
      await create(at(24, '18:00', '19:30')).expect(201);
      const hoa = await cls('Hoá', gv2);
      expectConflict(await create(at(24, '18:00', '19:30'), { classId: hoa }), [
        ['Toán', cover, at(24, '18:00', '19:30')],
      ]);
    });

    it('buổi bù, buổi kiểm tra hay buổi đã lưu trữ ở đúng giờ đó không thay cho ô cố định', async () => {
      await session(toan, SLOT, { type: 'makeup', status: 'cancelled' });
      await session(toan, SLOT, {
        status: 'cancelled',
        archivedAt: new Date(),
      });
      expectConflict(await create(OVER), [['Toán', null, SLOT]]);
    });

    it('GV xin dời mà chưa duyệt: ô cũ rảnh, giờ xin dời thì bận', async () => {
      const id = await session(toan, SLOT);
      const to = at(5, '08:00', '09:30');
      await call('patch', `/sessions/${id}`, to, gvToken).expect(200);
      await create(OVER).expect(201);
      expectConflict(await create(to), [['Toán', id, to]]);
    });

    it('ô của chính lớp đó: buổi thường và kiểm tra thì được, buổi bù thì chặn', async () => {
      const own = (n: number, type: string) =>
        create(at(n, '18:00', '19:30'), { classId: toan, type });
      await own(3, 'regular').expect(201);
      await own(10, 'exam').expect(201);
      expectConflict(await own(17, 'makeup'), [
        ['Toán', null, at(17, '18:00', '19:30')],
      ]);
      // Ô đó đã cho nghỉ thì xếp bù được.
      await call('post', '/sessions/skip-occurrence', {
        classId: toan,
        date: day(17),
        startTime: '18:00',
        reason: 'Nghỉ lễ',
      }).expect(201);
      await own(17, 'makeup').expect(201);
    });

    it('PATCH: chặn khi dời, đổi GV, duyệt, mở lại; buổi đang trùng sẵn vẫn sửa được ghi chú', async () => {
      const slot: [string, null, typeof SLOT] = ['Toán', null, SLOT];
      const patch = (id: string, body: object) =>
        call('patch', `/sessions/${id}`, body);
      const other = await session(ly, at(4, '08:00', '09:30'));
      expectConflict(await patch(other, OVER), [slot]);

      const hoa = await cls('Hoá', gv2);
      const byOther = await session(hoa, OVER);
      expectConflict(await patch(byOther, { teacherId: gv }), [slot]);

      const pending = await session(ly, OVER, { status: 'pending' });
      expectConflict(await patch(pending, { status: 'approved' }), [slot]);
      await patch(pending, { status: 'cancelled' }).expect(200);
      expectConflict(await patch(pending, { status: 'approved' }), [slot]);

      const old = await session(ly, OVER);
      await patch(old, { note: 'Mang máy tính', room: 'P2' }).expect(200);
      await patch(old, { ...OVER, status: 'approved' }).expect(200);
    });

    it('chuyển buổi sang lớp khác cùng GV: ô của lớp cũ lại học như thường nên trùng', async () => {
      const id = await session(toan, SLOT);
      expectConflict(await call('patch', `/sessions/${id}`, { classId: ly }), [
        ['Toán', null, SLOT],
      ]);
      // Cùng lớp thì buổi đang sửa vẫn giữ ô của nó.
      await call('patch', `/sessions/${id}`, at(3, '18:15', '19:45')).expect(
        200,
      );
    });

    it('huỷ và học bù: giờ bù trùng ô cố định => 409 kèm report; giờ của chính buổi vừa huỷ thì được', async () => {
      const goc = await session(ly, at(5, '18:00', '19:30'));
      const ask = (id: string, time: typeof SLOT, extra: object = {}) =>
        call('post', `/sessions/${id}/cancel-and-makeup`, {
          reason: 'GV ốm',
          makeupStartTime: time.startTime,
          makeupEndTime: time.endTime,
          ...extra,
        });
      const res = await ask(goc, OVER);
      expectConflict(res, [['Toán', null, SLOT]]);
      expect(res.body.report.policyDecision.canCreate).toBe(false);
      const preview = await ask(goc, OVER, { dryRun: true });
      expect(preview.body.report.teacherConflicts).toHaveLength(1);

      const toanBuoi = await session(toan, SLOT);
      // Bù ngay vào buổi tuần sau của chính lớp thì lớp học hai buổi cùng lúc.
      expectConflict(await ask(toanBuoi, at(10, '18:00', '19:30')), [
        ['Toán', null, at(10, '18:00', '19:30')],
      ]);
      await ask(toanBuoi, at(3, '18:30', '20:00')).expect(201);
    });

    it('khôi phục buổi đã lưu trữ trùng ô cố định của lớp khác => 409', async () => {
      const old = await session(ly, OVER);
      await call('post', `/sessions/${old}/archive`, {}).expect(200);
      expectConflict(await call('post', `/sessions/${old}/restore`), [
        ['Toán', null, SLOT],
      ]);
      await setClass(toan, { status: 'inactive' });
      await call('post', `/sessions/${old}/restore`).expect(200);
    });

    it('từ chối yêu cầu dời: lớp đang trùng lịch cố định từ trước vẫn giữ được buổi', async () => {
      const id = await session(ly, OVER);
      await call(
        'patch',
        `/sessions/${id}`,
        at(5, '08:00', '09:30'),
        gvToken,
      ).expect(200);
      const res = await call('patch', `/sessions/${id}`, {
        status: 'cancelled',
      });
      expect(res.body).toMatchObject({ status: 'approved', ...OVER });
    });
  });

  describe('tạo hàng loạt', () => {
    it('hai lớp cùng GV đang trùng lịch: chỉ các ngày trùng bị báo, skipConflicts bỏ đúng các ngày đó', async () => {
      await setClass(ly, {
        schedule: [weekly(3, '19:00', '20:30'), weekly(4, '19:00', '20:30')],
      });
      // Ngày 10 lớp Toán nghỉ nên lớp Lý học được.
      await session(toan, at(10, '18:00', '19:30'), { status: 'cancelled' });
      const body = { classId: ly, startDate: day(1), endDate: day(17) };
      const clash = [3, 17].map((n): [string, null, typeof SLOT] => [
        'Toán',
        null,
        at(n, '18:00', '19:30'),
      ]);
      expectConflict(await call('post', '/sessions/generate', body), clash);
      expect(await count()).toBe(1);
      const res = await call(
        'post',
        '/sessions/generate?skipConflicts=true',
        body,
      );
      expect(res.status).toBe(201);
      expect(res.body.sessions.map((s: any) => s.startTime)).toEqual(
        [4, 10, 11].map((n) => at(n, '19:00', '20:30').startTime),
      );
      expect(
        res.body.skipped.map((s: any) => [
          s.code,
          s.startTime,
          s.conflicts[0].className,
        ]),
      ).toEqual(
        [3, 17].map((n) => [
          'TEACHER_CONFLICT',
          at(n, '19:00', '20:30').startTime,
          'Toán',
        ]),
      );
    });

    it('tạo từ lịch cố định của chính lớp: buổi thường và buổi kiểm tra đều không tự trùng', async () => {
      const gen = (type: string, from: number, to: number) =>
        call('post', '/sessions/generate', {
          classId: toan,
          startDate: day(from),
          endDate: day(to),
          type,
        });
      expect((await gen('regular', 1, 10)).body.sessions).toHaveLength(2);
      expect((await gen('exam', 11, 24)).body.sessions).toHaveLength(2);
    });

    it('bulk: có buổi trùng ô cố định thì không ghi gì; skipConflicts bỏ buổi đó', async () => {
      const body = { classId: ly, sessions: [at(2, '18:00', '19:30'), OVER] };
      expectConflict(await call('post', '/sessions/bulk', body), [
        ['Toán', null, SLOT],
      ]);
      expect(await count()).toBe(0);
      const res = await call('post', '/sessions/bulk?skipConflicts=true', body);
      expect([res.body.created.length, res.body.skipped.length]).toEqual([
        1, 1,
      ]);
    });
  });

  describe('POST /sessions/check-conflict', () => {
    const check = (body: object, token = admin) =>
      call('post', '/sessions/check-conflict', body, token);

    it('báo cả ô cố định, kèm tên lớp và giờ, không có _id; buổi thật đứng trước', async () => {
      const real = await session(ly, at(3, '19:30', '21:00'));
      const res = await check({ teacherId: gv, ...OVER });
      expect(res.body.hasConflict).toBe(true);
      expect(res.body.conflicts).toHaveLength(2);
      expect(res.body.conflicts[0]._id).toBe(real);
      expect(res.body.conflicts[1]).toEqual({
        classId: { _id: toan, name: 'Toán' },
        ...SLOT,
      });
      const slotOnly = await check({
        teacherId: gv,
        ...at(10, '18:00', '19:30'),
      });
      expect(slotOnly.body.hasConflict).toBe(true);
      expect(
        (await check({ teacherId: gv, ...at(4, '18:00', '19:30') })).body,
      ).toEqual({ hasConflict: false, conflicts: [] });
    });

    it('không báo ô của chính lớp đang xếp, hoặc lớp của buổi đang sửa', async () => {
      const own = await check({ classId: toan, ...SLOT }, gvToken);
      expect(own.body.hasConflict).toBe(false);
      const id = await session(toan, at(4, '08:00', '09:30'));
      const editing = await check({ ...SLOT, excludeSessionId: id }, gvToken);
      expect(editing.body.hasConflict).toBe(false);
    });

    it('đang chuyển buổi sang lớp khác: báo ô của lớp cũ, giống lúc lưu', async () => {
      const id = await session(toan, SLOT);
      const res = await check({
        teacherId: gv,
        classId: ly,
        ...SLOT,
        excludeSessionId: id,
      });
      expect(res.body.conflicts).toEqual([
        { classId: { _id: toan, name: 'Toán' }, ...SLOT },
      ]);
    });
  });

  describe('lớp', () => {
    const clash = [weekly(3, '19:00', '20:30')];
    const TOAN: [string, null, typeof SLOT] = ['Toán', null, SLOT];
    const patch = (id: string, body: object) =>
      call('patch', `/classes/${id}`, body);
    const classOf = (id: string) =>
      m('ClassEntity').findById(id).lean<any>().exec();

    it('tạo lớp trùng lịch lớp khác của GV => 409, mỗi ca báo một lần ở ngày gần nhất', async () => {
      const body = { name: 'Hoá', teacherId: gv, schedule: clash };
      const res = await call('post', '/classes', body);
      expectConflict(res, [TOAN]);
      expect(res.body.message).toContain(
        `Toán 18:00–19:30 ngày ${formatVnDate(day(3))}`,
      );
      expect(await m('ClassEntity').countDocuments()).toBe(2);
      for (const ok of [
        { schedule: [weekly(3, '19:30', '21:00')] },
        { teacherId: gv2 },
        { teacherId: undefined },
        { status: 'inactive' },
      ]) {
        await call('post', '/classes', { ...body, ...ok }).expect(201);
      }
    });

    it('tạo lớp trùng buổi lẻ đã xếp của GV => 409 kèm buổi đó', async () => {
      const id = await session(ly, at(25, '08:00', '09:30'));
      expectConflict(
        await call('post', '/classes', {
          name: 'Hoá',
          teacherId: gv,
          schedule: [weekly(25, '09:00', '10:30')],
        }),
        [['Lý', id, at(25, '08:00', '09:30')]],
      );
    });

    it('khoảng ngày hai lớp không giao nhau thì không trùng', async () => {
      await setClass(toan, { endDate: vnDateTime(day(9)) });
      await call('post', '/classes', {
        name: 'Hoá',
        teacherId: gv,
        schedule: clash,
        startDate: day(10),
      }).expect(201);
    });

    it('ca đã qua trong hôm nay không tính; lớp khai giảng sau hơn một năm vẫn được kiểm', async () => {
      const early = [weekly(0, '00:00', '00:01')];
      await setClass(ly, { schedule: early });
      await call('post', '/classes', {
        name: 'Hoá',
        teacherId: gv,
        schedule: early,
        endDate: day(0),
      }).expect(201);
      const far = await call('post', '/classes', {
        name: 'Hoá',
        teacherId: gv,
        schedule: clash,
        startDate: day(400),
      });
      // 402 = 3 + 57 tuần: ngày học đầu tiên kể từ ngày khai giảng.
      expectConflict(far, [['Toán', null, at(402, '18:00', '19:30')]]);
    });

    it('đổi GV của lớp: xét lịch cố định và các buổi thật sắp tới đi theo GV mới', async () => {
      const hoa = await cls('Hoá', gv2, { schedule: clash });
      expectConflict(await patch(hoa, { teacherId: gv }), [TOAN]);
      expect(String((await classOf(hoa)).teacherId)).toBe(gv2);

      const sinh = await cls('Sinh', gv2);
      await session(sinh, OVER);
      expectConflict(await patch(sinh, { teacherId: gv }), [TOAN]);

      // Buổi đã qua, đã nghỉ, hoặc giao đích danh người khác thì không đi theo.
      const su = await cls('Sử', gv2);
      await session(su, OVER, { teacherId: new Types.ObjectId() });
      await session(su, at(10, '18:00', '19:30'), { status: 'cancelled' });
      await session(su, at(-4, '18:00', '19:30'));
      await session(toan, at(-4, '18:00', '19:30'));
      await patch(su, { teacherId: gv }).expect(200);
    });

    it('đổi GV: ô đã nghỉ của một trong hai lớp không tính', async () => {
      const hoa = await cls('Hoá', gv2, {
        schedule: clash,
        endDate: vnDateTime(day(10)),
      });
      await session(hoa, OVER, { status: 'cancelled' });
      await session(toan, at(10, '18:00', '19:30'), { status: 'cancelled' });
      await patch(hoa, { teacherId: gv }).expect(200);
    });

    describe('đổi GV: các buổi sắp tới gắn GV cũ', () => {
      const teacherOf = async (id: string) =>
        String((await m('Session').findById(id).lean<any>()).teacherId);
      const PAST = at(-1, '18:00', '19:30');
      const mine = (time: typeof SLOT, extra: object = {}) =>
        session(ly, time, { teacherId: gv, ...extra });

      it('chuyển sang GV mới; buổi dạy thay, đã bắt đầu, đã nghỉ, đã lưu trữ giữ nguyên', async () => {
        const gv3 = String(new Types.ObjectId());
        const next = await mine(SLOT);
        const makeup = await mine(at(5, '08:00', '09:30'), {
          type: 'makeup',
          status: 'pending',
        });
        const free = await session(ly, at(6, '08:00', '09:30'));
        const otherClass = await session(toan, at(7, '08:00', '09:30'), {
          teacherId: gv,
        });
        const kept = [
          await mine(PAST),
          await mine({
            startTime: new Date(Date.now() - 60_000).toISOString(),
            endTime: new Date(Date.now() + 3_600_000).toISOString(),
          }),
          await mine(at(8, '18:00', '19:30'), { status: 'cancelled' }),
          await mine(at(9, '18:00', '19:30'), {
            status: 'cancelled',
            archivedAt: new Date(),
          }),
          otherClass,
        ];
        const cover = await session(ly, at(12, '18:00', '19:30'), {
          teacherId: gv3,
        });
        await patch(ly, { teacherId: gv2, name: 'Lý 10' }).expect(200);
        expect(await teacherOf(next)).toBe(gv2);
        expect(await teacherOf(makeup)).toBe(gv2);
        // Buổi chưa gắn ai vẫn để trống, tự đi theo GV của lớp.
        expect(await teacherOf(free)).toBe('undefined');
        for (const id of kept) expect(await teacherOf(id)).toBe(gv);
        expect(await teacherOf(cover)).toBe(gv3);
        // GV cũ không còn xem được buổi sắp tới, vẫn xem được buổi mình đã dạy.
        await call('get', `/sessions/${next}`, undefined, gvToken).expect(404);
        await call('get', `/sessions/${kept[0]}`, undefined, gvToken).expect(
          200,
        );
      });

      it('sửa thông tin khác, hoặc gửi lại đúng GV cũ, thì không đụng buổi nào', async () => {
        const id = await mine(SLOT);
        const cover = await session(ly, at(5, '08:00', '09:30'), {
          teacherId: gv2,
        });
        await patch(ly, { teacherId: gv, name: 'Lý 10' }).expect(200);
        expect([await teacherOf(id), await teacherOf(cover)]).toEqual([
          gv,
          gv2,
        ]);
      });

      it('GV mới bận đúng một buổi sẽ chuyển => 409, lớp và mọi buổi giữ nguyên', async () => {
        const ids = [
          await mine(at(4, '08:00', '09:30')),
          await mine(at(5, '08:00', '09:30')),
        ];
        const hoa = await cls('Hoá', gv2);
        const busy = await session(hoa, at(5, '09:00', '10:30'));
        expectConflict(await patch(ly, { teacherId: gv2 }), [
          ['Hoá', busy, at(5, '09:00', '10:30')],
        ]);
        expect(String((await classOf(ly)).teacherId)).toBe(gv);
        for (const id of ids) expect(await teacherOf(id)).toBe(gv);
      });

      it('GV mới bận vào giờ của buổi đã nghỉ hoặc đã qua thì vẫn đổi được', async () => {
        const hoa = await cls('Hoá', gv2);
        await session(hoa, SLOT);
        await session(hoa, PAST);
        await mine(SLOT, { status: 'cancelled' });
        await mine(PAST);
        await patch(ly, { teacherId: gv2 }).expect(200);
      });

      it('buổi GV cũ xin dời chưa duyệt: chuyển, giữ nguyên yêu cầu, admin vẫn duyệt được', async () => {
        const id = await mine(SLOT);
        const to = at(5, '08:00', '09:30');
        await call('patch', `/sessions/${id}`, to, gvToken).expect(200);
        await patch(ly, { teacherId: gv2 }).expect(200);
        const res = await call('get', `/sessions/${id}`);
        expect(res.body).toMatchObject({
          status: 'pending',
          ...to,
          teacherId: { _id: gv2 },
          moveRequest: { ...SLOT, requestedBy: { _id: gv } },
        });
        await call('patch', `/sessions/${id}`, { status: 'approved' }).expect(
          200,
        );
        expect(await teacherOf(id)).toBe(gv2);
      });

      it('xin dời buổi đã qua giờ cũ mà chưa duyệt: người dạy vẫn là GV cũ', async () => {
        const id = await mine(PAST);
        await call(
          'patch',
          `/sessions/${id}`,
          at(5, '08:00', '09:30'),
          gvToken,
        ).expect(200);
        await patch(ly, { teacherId: gv2 }).expect(200);
        expect(await teacherOf(id)).toBe(gv);
      });

      it('lỗi giữa chừng: lớp vẫn là GV cũ, gửi lại thì làm nốt', async () => {
        const ids = [await mine(SLOT), await mine(at(5, '08:00', '09:30'))];
        const real = m('ClassEntity');
        jest.spyOn(real, 'findByIdAndUpdate').mockImplementationOnce((() => {
          throw new Error('mất kết nối');
        }) as never);
        await patch(ly, { teacherId: gv2 }).expect(500);
        expect(String((await classOf(ly)).teacherId)).toBe(gv);
        // Như thể lần trước mới chuyển được một buổi.
        await m('Session').updateOne({ _id: ids[1] }, { teacherId: gv });
        await patch(ly, { teacherId: gv2 }).expect(200);
        expect(String((await classOf(ly)).teacherId)).toBe(gv2);
        for (const id of ids) expect(await teacherOf(id)).toBe(gv2);
      });
    });

    it('đổi lịch hoặc kéo dài khoá học làm trùng => 409; không trùng thì lưu', async () => {
      expectConflict(await patch(ly, { schedule: clash }), [TOAN]);
      await patch(ly, { schedule: [weekly(4, '18:00', '19:30')] }).expect(200);

      const cu = await cls('Hoá', gv, {
        schedule: clash,
        endDate: vnDateTime(day(2)),
      });
      expectConflict(await patch(cu, { endDate: day(30) }), [TOAN]);
      await patch(cu, { endDate: day(1) }).expect(200);
    });

    it('lớp đang trùng sẵn: sửa thông tin khác, gửi lại lịch cũ, sửa ca khác vẫn được', async () => {
      const wrong = weekly(3, '19:00', '20:30');
      const hoa = await cls('Hoá', gv, { schedule: [wrong] });
      await patch(hoa, {
        name: 'Hoá 10',
        description: 'Ghi chú',
        teacherId: gv,
        status: 'active',
        schedule: [{ ...wrong, room: 'P5' }],
      }).expect(200);
      await patch(hoa, {
        schedule: [wrong, weekly(4, '18:00', '19:30')],
      }).expect(200);
      expectConflict(
        await patch(hoa, {
          schedule: [weekly(3, '18:30', '20:00'), weekly(4, '18:00', '19:30')],
        }),
        [TOAN],
      );
      // Sửa cho hết trùng thì lưu được.
      await patch(hoa, { schedule: [weekly(3, '19:30', '21:00')] }).expect(200);
    });

    it('buổi thật của chính lớp không làm lớp tự trùng khi đổi lịch hay đổi GV', async () => {
      await session(toan, SLOT);
      await session(toan, at(4, '18:00', '19:30'), {
        type: 'makeup',
        teacherId: gv,
      });
      await patch(toan, {
        schedule: [weekly(3, '18:30', '20:00'), weekly(4, '18:00', '19:30')],
      }).expect(200);
      await patch(toan, { teacherId: gv2 }).expect(200);
    });

    it('mở lại lớp ngừng hoạt động mà trùng => 409; lớp đang ngừng thì đổi lịch, đổi GV thoải mái', async () => {
      const hoa = await cls('Hoá', gv2, { status: 'inactive' });
      await patch(hoa, { schedule: clash, teacherId: gv }).expect(200);
      expectConflict(await patch(hoa, { status: 'active' }), [TOAN]);
      expect((await classOf(hoa)).status).toBe('inactive');
      await patch(hoa, {
        status: 'active',
        schedule: [weekly(3, '19:30', '21:00')],
      }).expect(200);
    });

    it('khôi phục lớp đã lưu trữ mà trùng => 409, vẫn đang lưu trữ; đổi GV rồi khôi phục được', async () => {
      const hoa = await cls('Hoá', gv, { schedule: clash });
      await call('post', `/classes/${hoa}/archive`, {}).expect(200);
      expectConflict(await call('post', `/classes/${hoa}/restore`), [TOAN]);
      expect((await classOf(hoa)).archivedAt).toBeTruthy();
      await patch(hoa, { teacherId: gv2 }).expect(200);
      await call('post', `/classes/${hoa}/restore`).expect(200);

      // Trước khi lưu trữ đã ngừng thì khôi phục về ngừng, chưa chiếm giờ của GV.
      const su = await cls('Sử', gv, { schedule: clash, status: 'inactive' });
      await call('post', `/classes/${su}/archive`, {}).expect(200);
      await call('post', `/classes/${su}/restore`).expect(200);
    });
  });
});
