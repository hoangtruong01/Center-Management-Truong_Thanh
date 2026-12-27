/**
 * CLS-01: server chặn trùng lịch giáo viên ở mọi đường tạo hoặc dời buổi.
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

describe('CLS-01: trùng lịch giáo viên (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let admin: string;
  let gv: string;
  let gvToken: string;
  let gv2: string;
  let toan: string;
  let ly: string;
  let hoa: string; // lớp của gv2
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const http = () => request(app.getHttpServer());
  const call = (
    method: 'get' | 'post' | 'patch',
    url: string,
    body?: object,
    token = admin,
  ) => http()[method](url).set('Authorization', `Bearer ${token}`).send(body);
  const user = async (key: string, role: string) =>
    String(
      (
        await m('User').create({
          name: key,
          email: `${key}@tc.test`,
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
        .send({ email: `${key}@tc.test`, password: 'Test123!' })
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
  const count = () => m('Session').countDocuments();
  const expectConflict = (res: request.Response, ids: Array<string | null>) => {
    expect([res.status, res.body.code]).toEqual([409, 'TEACHER_CONFLICT']);
    expect(res.body.conflicts.map((c: any) => c.sessionId)).toEqual(ids);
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
    await user('admin', 'admin');
    gv = await user('gv', 'teacher');
    gv2 = await user('gv2', 'teacher');
    admin = await login('admin');
    gvToken = await login('gv');
  });
  beforeEach(async () => {
    await m('Session').deleteMany({});
    await m('ClassEntity').deleteMany({});
    toan = await cls('Toán', gv);
    ly = await cls('Lý', gv);
    hoa = await cls('Hoá', gv2);
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('tạo buổi trùng giờ buổi lớp khác của GV => 409 kèm buổi trùng, không ghi gì; sát giờ thì được', async () => {
    const busy = await session(toan, at(3, '18:00', '19:30'));
    const time = at(3, '19:00', '20:30');
    for (const token of [admin, gvToken]) {
      const res = await call(
        'post',
        '/sessions',
        { classId: ly, ...time },
        token,
      );
      expectConflict(res, [busy]);
      expect(res.body.message).toBe(
        `Giáo viên đã có buổi dạy trùng giờ: Toán 18:00–19:30 ngày ${formatVnDate(day(3))}.`,
      );
      expect(res.body.conflicts[0]).toEqual({
        requestedStart: time.startTime,
        requestedEnd: time.endTime,
        sessionId: busy,
        classId: toan,
        className: 'Toán',
        ...at(3, '18:00', '19:30'),
      });
    }
    expect(await count()).toBe(1);
    await call('post', '/sessions', {
      classId: ly,
      ...at(3, '19:30', '21:00'),
    }).expect(201);
  });

  it('dạy thay: GV thay bận, GV gốc rảnh; buổi đã huỷ không tính', async () => {
    const sub = await session(hoa, at(3, '18:00', '19:00'), { teacherId: gv });
    expectConflict(
      await call('post', '/sessions', {
        classId: toan,
        ...at(3, '18:00', '19:00'),
      }),
      [sub],
    );
    const khac = await cls('Hoá 2', gv2);
    await call('post', '/sessions', {
      classId: khac,
      ...at(3, '18:00', '19:00'),
    }).expect(201);
    await session(toan, at(4, '18:00', '19:00'), { status: 'cancelled' });
    await call('post', '/sessions', {
      classId: ly,
      ...at(4, '18:00', '19:00'),
    }).expect(201);
  });

  it('trùng đúng ô buổi thường của chính lớp: giữ câu báo cũ', async () => {
    await session(toan, at(3, '18:00', '19:00'));
    const res = await call('post', '/sessions', {
      classId: toan,
      ...at(3, '18:00', '19:00'),
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toContain('Lớp đã có buổi học thường');
  });

  it('PATCH: chặn khi dời giờ, đổi GV, đổi lớp, mở lại, duyệt; không chặn khi sửa ghi chú, huỷ', async () => {
    const busy = await session(toan, at(3, '18:00', '19:00'));
    const other = await session(ly, at(3, '20:00', '21:00'));
    const patch = (id: string, body: object) =>
      call('patch', `/sessions/${id}`, body);
    expectConflict(await patch(other, at(3, '18:30', '19:30')), [busy]);
    const hoaBuoi = await session(hoa, at(3, '18:00', '19:00'));
    expectConflict(await patch(hoaBuoi, { teacherId: gv }), [busy]);
    expectConflict(await patch(hoaBuoi, { classId: ly }), [busy]);
    const off = await session(ly, at(3, '18:00', '19:00'), {
      status: 'cancelled',
    });
    expectConflict(await patch(off, { status: 'approved' }), [busy]);
    // Dữ liệu cũ đã trùng sẵn: không duyệt được, nhưng vẫn sửa ghi chú, huỷ được; gửi lại đúng giờ
    // cũ cũng không sao. Buổi đã duyệt mà trùng sẵn thì gửi lại trạng thái cũ không bị kiểm.
    const pending = await session(ly, at(3, '18:00', '19:00'), {
      status: 'pending',
    });
    expectConflict(await patch(pending, { status: 'approved' }), [busy]);
    expect((await m('Session').findById(pending).lean<any>()).status).toBe(
      'pending',
    );
    const same = { note: 'ok', classId: ly, ...at(3, '18:00', '19:00') };
    await patch(pending, same).expect(200);
    await m('Session').updateOne({ _id: pending }, { status: 'approved' });
    await patch(pending, { ...same, status: 'approved' }).expect(200);
    await patch(pending, { status: 'cancelled' }).expect(200);
    // Dời chính nó chồng lên giờ cũ của nó.
    await patch(busy, at(3, '18:30', '19:30')).expect(200);
  });

  it('GV dời buổi đã giao người khác dạy thay: báo trùng nhưng không lộ lịch của người đó', async () => {
    await session(hoa, at(3, '18:00', '19:00'));
    const mine = await session(toan, at(3, '20:00', '21:00'), {
      teacherId: gv2,
    });
    const res = await call(
      'patch',
      `/sessions/${mine}`,
      at(3, '18:00', '19:00'),
      gvToken,
    );
    expectConflict(res, [null]);
    expect(JSON.stringify(res.body)).not.toContain('Hoá');
  });

  it('bulk: có 1 buổi trùng thì không ghi gì; skipConflicts bỏ buổi trùng', async () => {
    const busy = await session(toan, at(3, '18:00', '19:00'));
    const body = {
      classId: ly,
      sessions: [
        at(2, '18:00', '19:00'),
        at(3, '18:00', '19:00'),
        at(4, '18:00', '19:00'),
        at(4, '18:30', '19:30'), // trùng buổi ngay trước trong cùng yêu cầu
      ],
    };
    expectConflict(await call('post', '/sessions/bulk', body), [busy, null]);
    expect(await count()).toBe(1);
    const res = await call('post', '/sessions/bulk?skipConflicts=true', body);
    expect(res.status).toBe(201);
    expect(res.body.created.map((s: any) => s.startTime)).toEqual([
      at(2, '18:00', '19:00').startTime,
      at(4, '18:00', '19:00').startTime,
    ]);
    expect(res.body.skipped.map((s: any) => [s.code, s.startTime])).toEqual([
      ['TEACHER_CONFLICT', at(3, '18:00', '19:00').startTime],
      ['TEACHER_CONFLICT', at(4, '18:30', '19:30').startTime],
    ]);
    const saved = await m('Session').findById(res.body.created[0]._id).lean();
    expect(saved).toMatchObject({
      dateKey: day(2),
      slotKey: '18:00',
      isActive: true,
      status: 'approved',
    });
    // Ô đã có buổi ở giữa danh sách: không ghi dở buổi đứng trước.
    const again = await call('post', '/sessions/bulk', {
      classId: ly,
      sessions: [at(5, '18:00', '19:00'), at(2, '18:00', '19:00')],
    });
    expect([again.status, again.body.message]).toEqual([
      409,
      expect.stringContaining('Lớp đã có buổi học thường'),
    ]);
    expect(await count()).toBe(3);
  });

  it('bulk: ô vừa bị chiếm lúc đang ghi => 409, gỡ hết các buổi của lô', async () => {
    const model = m('Session');
    const original = model.insertMany.bind(model);
    const spy = jest
      .spyOn(model, 'insertMany')
      .mockImplementationOnce(async (...args: any[]) => {
        await session(ly, at(3, '18:00', '19:00'));
        return (original as any)(...args);
      });
    const res = await call('post', '/sessions/bulk', {
      classId: ly,
      sessions: [at(2, '18:00', '19:00'), at(3, '18:00', '19:00')],
    });
    spy.mockRestore();
    expect(res.status).toBe(409);
    expect(await count()).toBe(1);
  });

  it('generate: theo khoảng ngày của lớp, chặn hoặc bỏ buổi trùng, tối đa 180 ngày', async () => {
    const lop = await cls('Anh', gv, {
      startDate: new Date(`${day(7)}T00:00:00.000Z`),
      endDate: new Date(`${day(21)}T00:00:00.000Z`),
      schedule: [
        {
          dayOfWeek: vnDayOfWeek(today),
          startTime: '18:00',
          endTime: '19:00',
          room: 'P1',
        },
      ],
    });
    const gen = (to: number, q = '') =>
      call('post', `/sessions/generate${q}`, {
        classId: lop,
        startDate: today,
        endDate: day(to),
      });
    const tooLong = await gen(180);
    expect([tooLong.status, tooLong.body.code]).toEqual([
      400,
      'SESSION_RANGE_TOO_LARGE',
    ]);
    const busy = await session(toan, at(14, '18:30', '19:30'));
    expectConflict(await gen(179), [busy]);
    expect(await count()).toBe(1);
    const res = await gen(179, '?skipConflicts=true');
    expect(res.status).toBe(201);
    expect(
      res.body.sessions.map((s: any) => [s.startTime, s.room, s.status]),
    ).toEqual([
      [at(7, '18:00', '19:00').startTime, 'P1', 'approved'],
      [at(21, '18:00', '19:00').startTime, 'P1', 'approved'],
    ]);
    expect(res.body.skipped).toHaveLength(1);
    // Chạy lại: buổi đã có không tạo thêm và không bị tính là trùng.
    await m('Session').deleteOne({ _id: busy });
    const again = await gen(179);
    expect(again.body.sessions.map((s: any) => s.startTime)).toEqual([
      at(14, '18:00', '19:00').startTime,
    ]);
    expect(await count()).toBe(3);
  });

  it('generate: buổi đã xê dịch trong ô vẫn giữ ô (kể cả đã nghỉ); buổi đã lưu trữ thì không', async () => {
    const lop = await cls('Anh', gv, {
      schedule: [
        {
          dayOfWeek: vnDayOfWeek(today),
          startTime: '18:00',
          endTime: '19:30',
        },
      ],
    });
    await session(lop, at(7, '18:30', '20:00'));
    await session(lop, at(14, '18:15', '19:45'), { status: 'cancelled' });
    await session(lop, at(21, '18:00', '19:30'), {
      status: 'cancelled',
      type: 'makeup',
      archivedAt: new Date(),
    });
    // GV xin dời khỏi ô ngày 28 và 35: chỉ yêu cầu còn chờ duyệt mới giữ ô.
    for (const [n, status] of [
      [28, 'cancelled'],
      [35, 'pending'],
    ] as const) {
      await session(lop, at(n + 1, '08:00', '09:00'), {
        status,
        moveRequest: at(n, '18:00', '19:30'),
      });
    }
    const res = await call('post', '/sessions/generate', {
      classId: lop,
      startDate: day(1),
      endDate: day(35),
    });
    expect(res.status).toBe(201);
    expect(res.body.sessions.map((s: any) => s.startTime)).toEqual([
      at(21, '18:00', '19:30').startTime,
      at(28, '18:00', '19:30').startTime,
    ]);
    expect(res.body.skipped).toEqual([]);
  });

  it('generate: ca kế bên lấn sang vài phút không giữ ô của ca sau', async () => {
    const lop = await cls('Văn', gv, {
      schedule: [
        ['18:00', '19:30'],
        ['19:30', '21:00'],
      ].map(([startTime, endTime]) => ({
        dayOfWeek: vnDayOfWeek(today),
        startTime,
        endTime,
      })),
    });
    // Ngày 7: ca đầu đã nghỉ. Ngày 14: ca đầu còn học nên trùng giờ GV với ca sau.
    await session(lop, at(7, '18:10', '19:40'), { status: 'cancelled' });
    await session(lop, at(14, '18:10', '19:40'));
    const res = await call('post', '/sessions/generate?skipConflicts=true', {
      classId: lop,
      startDate: day(1),
      endDate: day(14),
    });
    expect(res.status).toBe(201);
    expect(res.body.sessions.map((s: any) => s.startTime)).toEqual([
      at(7, '19:30', '21:00').startTime,
    ]);
    expect(res.body.skipped.map((s: any) => s.startTime)).toEqual([
      at(14, '19:30', '21:00').startTime,
    ]);
  });

  it('huỷ và học bù không tạo được: lý do bằng tiếng Việt', async () => {
    const hs = await user('hs', 'student');
    const clash = await cls('Sinh', gv2, { studentIds: [hs] });
    const lop = await cls('Sử', gv, { studentIds: [hs] });
    const goc = await session(lop, at(3, '18:00', '19:00'), { room: 'P1' });
    const ask = (n: number, extra: object = {}) =>
      call('post', `/sessions/${goc}/cancel-and-makeup`, {
        reason: 'GV ốm',
        makeupStartTime: at(n, '18:00', '19:00').startTime,
        makeupEndTime: at(n, '18:00', '19:00').endTime,
        ...extra,
      });
    await session(clash, at(5, '18:00', '19:00'));
    await session(hoa, at(6, '18:00', '19:00'), { room: 'P1' });
    const strict = await ask(5);
    expect([strict.status, strict.body.message]).toEqual([
      400,
      'Có 1 học sinh trùng lịch vào giờ này',
    ]);
    expect(
      (await ask(5, { policy: 'allow_with_threshold' })).body.message,
    ).toBe('Có 100% học sinh trùng lịch, vượt ngưỡng 15%');
    expect((await ask(6)).body.message).toBe(
      'Phòng học đã có buổi khác vào giờ này',
    );
    const manual = await ask(5, {
      policy: 'allow_with_manual_resolution',
      dryRun: true,
    });
    expect(manual.body.report.policyDecision).toMatchObject({
      canCreate: true,
      reason: 'Có 1 học sinh trùng lịch, cần xử lý thủ công',
    });
  });

  it('huỷ và học bù bấm hai lần: chỉ một buổi bù, lần sau 409', async () => {
    const goc = await session(ly, at(3, '18:00', '19:00'));
    const time = at(5, '18:00', '19:00');
    const press = () =>
      call('post', `/sessions/${goc}/cancel-and-makeup`, {
        reason: 'GV ốm',
        makeupStartTime: time.startTime,
        makeupEndTime: time.endTime,
      });
    const twice = await Promise.all([press(), press(), press()]);
    expect(twice.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    for (const res of [
      ...twice.filter((r) => r.status === 409),
      await press(),
    ]) {
      expect(res.status).toBe(409);
      // Bấm sau khi buổi bù đã có thì trùng lịch GV hoặc báo buổi đã nghỉ, tuỳ lúc đọc.
      expect(['SESSION_ALREADY_CANCELLED', 'TEACHER_CONFLICT']).toContain(
        res.body.code,
      );
    }
    expect((await press()).body).toMatchObject({
      code: 'SESSION_ALREADY_CANCELLED',
      message:
        'Buổi này đã nghỉ, không tạo thêm buổi bù. Vui lòng tải lại lịch để xem.',
    });
    expect(await count()).toBe(2);
  });

  it('huỷ và học bù đúng lúc buổi bị huỷ hoặc dời: không tạo buổi bù', async () => {
    const time = at(5, '18:00', '19:00');
    for (const [change, code] of [
      [{ status: 'cancelled' }, 'SESSION_ALREADY_CANCELLED'],
      [at(4, '18:00', '19:00'), 'SESSION_BUSY'],
    ] as const) {
      const goc = await session(ly, at(3, '18:00', '19:00'));
      const Session = m('Session');
      const real = Session.findOneAndUpdate.bind(Session) as any;
      jest.spyOn(Session, 'findOneAndUpdate').mockImplementationOnce(((
        ...args: any[]
      ) => ({
        exec: async () => {
          await Session.updateOne({ _id: goc }, change);
          return real(...args).exec();
        },
      })) as never);
      const res = await call('post', `/sessions/${goc}/cancel-and-makeup`, {
        reason: 'GV ốm',
        makeupStartTime: time.startTime,
        makeupEndTime: time.endTime,
      });
      jest.restoreAllMocks();
      expect([res.status, res.body.code]).toEqual([409, code]);
      expect(await count()).toBe(1);
      await m('Session').deleteMany({});
    }
  });

  it('huỷ và học bù: GV bận => 409 kèm report, buổi gốc giữ nguyên; xem trước vẫn trả report', async () => {
    const busy = await session(toan, at(5, '18:00', '19:00'));
    const goc = await session(ly, at(3, '18:00', '19:00'));
    const time = at(5, '18:00', '19:00');
    const body = {
      reason: 'GV ốm',
      makeupStartTime: time.startTime,
      makeupEndTime: time.endTime,
    };
    const url = `/sessions/${goc}/cancel-and-makeup`;
    const res = await call('post', url, body);
    expectConflict(res, [busy]);
    expect(res.body.report.policyDecision.canCreate).toBe(false);
    expect((await m('Session').findById(goc).lean<any>()).status).toBe(
      'approved',
    );
    const preview = await call('post', url, { ...body, dryRun: true });
    expect(preview.body.report.teacherConflicts[0]).toMatchObject({
      sessionId: busy,
      ...time,
    });
  });

  it('khôi phục buổi đã lưu trữ khi GV đã có buổi khác => 409', async () => {
    const old = await session(ly, at(3, '18:00', '19:00'));
    await call('post', `/sessions/${old}/archive`, {}).expect(200);
    const busy = await session(toan, at(3, '18:00', '19:00'));
    expectConflict(await call('post', `/sessions/${old}/restore`), [busy]);
    await m('Session').deleteOne({ _id: busy });
    await call('post', `/sessions/${old}/restore`).expect(200);
  });
});
