/**
 * Điểm danh theo thời khoá biểu vào đúng giờ một ô lịch cố định, trong ngày lớp còn buổi khác:
 * ghi vào buổi của đúng ô đó (chưa có thì tạo), không ghi nhầm sang buổi khác.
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
  vnDateKey,
  vnDateTime,
  vnDayOfWeek,
  vnTimeKey,
} from '../src/utils/vn-time';

// Ngày mai: buổi chưa bắt đầu nên còn dời và cho nghỉ được.
const DATE = addDaysToDateKey(vnDateKey(new Date()), 1);
const NEXT_DATE = addDaysToDateKey(DATE, 1);
const at = (from: string, to: string, date = DATE) => ({
  startTime: vnDateTime(date, from).toISOString(),
  endTime: vnDateTime(date, to).toISOString(),
});
const EXAM = at('14:39', '14:45');

describe('Điểm danh vào ô lịch cố định khi ngày đó có buổi khác (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let lop: string;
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
  const mark = (startTime?: string, who = 'gv') =>
    call(
      'post',
      '/attendance/timetable?notify=1',
      {
        classId: lop,
        date: DATE,
        startTime,
        records: [{ studentId: id.hs, status: 'absent' }],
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
  const sessions = () => m('Session').countDocuments();
  /** Các buổi có điểm danh. */
  const marked = async () =>
    (await m('Attendance').find().lean<any[]>()).map((a) =>
      String(a.sessionId),
    );
  /** Nội dung báo vắng phụ huynh nhận được. */
  const inbox = async () =>
    (
      await m('Notification')
        .find({ userId: id.ph, dedupeKey: /^attendance:/ })
        .lean<any[]>()
    ).map((n) => n.body as string);
  /** Ghi vào `sessionId`, chỉ buổi đó, và phụ huynh nhận một tin nêu giờ `time`. */
  const expectOnly = async (
    res: request.Response,
    sessionId: string,
    time: string,
  ) => {
    expect([res.status, res.body.sessionId]).toEqual([201, sessionId]);
    expect(res.body.needsReview).toBe(false);
    expect(await marked()).toEqual([sessionId]);
    expect(await inbox()).toEqual([expect.stringContaining(time)]);
    expect(await m('Session').countDocuments({ needsReview: true })).toBe(0);
  };
  /** Chưa có buổi cho ô: tạo đúng một buổi của ô đó rồi ghi vào. */
  const expectNew = async (before: number, res: request.Response) => {
    expect(res.body).toMatchObject({ matchedBy: 'exact', startTime: '14:46' });
    await expectOnly(res, res.body.sessionId as string, '14:46');
    expect(await sessions()).toBe(before + 1);
    expect(
      await m('Session').findById(res.body.sessionId).lean(),
    ).toMatchObject({
      startTime: vnDateTime(DATE, '14:46'),
      endTime: vnDateTime(DATE, '16:16'),
      type: 'regular',
      status: 'approved',
      room: 'P1',
    });
  };
  /** Chạy `act` ngay sau lần đầu request điểm danh kế tiếp đọc xong các buổi của ngày. */
  const afterFirstRead = (act: () => Promise<unknown>) => {
    const model = m('Session');
    const find = model.find.bind(model);
    const spy = jest
      .spyOn(model, 'find')
      .mockImplementation((filter?: object) => {
        spy.mockRestore();
        const query = find(filter);
        const exec = query.exec.bind(query);
        query.exec = async () => {
          const rows = await exec();
          await act();
          return rows;
        };
        return query;
      });
  };
  const expectRefused = async (res: request.Response, status: 404 | 409) => {
    expect([res.status, res.body.code]).toEqual([
      status,
      status === 409 ? 'SESSION_CANCELLED' : undefined,
    ]);
    expect(await marked()).toEqual([]);
    expect(await inbox()).toEqual([]);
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
    await Promise.all(
      ['Session', 'Attendance', 'Notification'].map((x) => m(x).init()),
    );
    const passwordHash = await bcrypt.hash('Test123!', 4);
    for (const [key, role] of [
      ['admin', 'admin'],
      ['gv', 'teacher'],
      ['thay', 'teacher'],
      ['hs', 'student'],
      ['ph', 'parent'],
    ]) {
      const email = `${key}@slot.test`;
      const doc = await m('User').create({
        name: key,
        email,
        role,
        status: 'active',
        passwordHash,
        ...(key === 'ph' ? { childrenIds: [id.hs] } : {}),
      });
      id[key] = String(doc._id);
      token[key] = (
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email, password: 'Test123!' })
      ).body.accessToken as string;
    }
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
          studentIds: [id.hs],
          schedule: [
            ['14:46', '16:16'],
            ['16:16', '17:46'],
          ].map(([startTime, endTime]) => ({
            dayOfWeek: vnDayOfWeek(DATE),
            startTime,
            endTime,
            room: 'P1',
          })),
        })
      )._id,
    );
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('ô chưa có buổi', () => {
    const others: Array<[string, Array<[object, object]>]> = [
      ['một buổi kiểm tra', [[EXAM, { type: 'exam' }]]],
      ['một buổi học bù', [[at('08:00', '09:30'), { type: 'makeup' }]]],
      ['buổi của ca khác', [[at('16:16', '17:46'), {}]]],
      [
        'nhiều buổi khác',
        [
          [EXAM, { type: 'exam' }],
          [at('16:16', '17:46'), {}],
          [at('08:00', '09:30'), { type: 'makeup' }],
        ],
      ],
      // Ca 16:16 học sớm, lấn sang ô 14:46: `fixedStart` cho biết vẫn là ca 16:16.
      [
        'buổi của ca sau bắt đầu sớm',
        [
          [
            at('15:00', '16:40'),
            { fixedStart: vnDateTime(DATE, '16:16').toISOString() },
          ],
        ],
      ],
    ];
    it.each(others)(
      'ngày đó có %s: tạo buổi cho đúng ô, không ghi vào buổi khác',
      async (_name, rows) => {
        for (const [time, extra] of rows) await session(time, extra);
        await expectNew(rows.length, await mark('14:46'));
        // Gửi lại lần nữa vẫn là buổi đó.
        await mark('14:46').expect(201);
        expect(await sessions()).toBe(rows.length + 1);
        expect(await inbox()).toHaveLength(1);
      },
    );

    it('chiều ngược lại: điểm danh buổi kiểm tra 14:39 không sinh buổi 14:46', async () => {
      const exam = await session(EXAM, { type: 'exam' });
      await expectOnly(await mark('14:39'), exam, '14:39');
      expect(await sessions()).toBe(1);
      // Sau đó điểm danh ô 14:46 thì thành hai buổi, mỗi buổi một lượt.
      const slot = (await mark('14:46').expect(201)).body.sessionId as string;
      expect((await marked()).sort()).toEqual([exam, slot].sort());
      expect(await sessions()).toBe(2);
    });

    it('GV và admin gửi cùng lúc: chỉ tạo một buổi, phụ huynh nhận một tin', async () => {
      await session(EXAM, { type: 'exam' });
      const all = await Promise.all(
        ['gv', 'admin', 'gv', 'admin'].map((who) => mark('14:46', who)),
      );
      expect(new Set(all.map((r) => r.body.sessionId as string)).size).toBe(1);
      for (const res of all) await expectNew(1, res);
    });

    it('admin tạo xong buổi của ô ngay sau khi request của GV đọc các buổi: vào đúng buổi đó, vẫn là exact', async () => {
      await session(EXAM, { type: 'exam' });
      let first!: request.Response;
      afterFirstRead(async () => (first = await mark('14:46', 'admin')));
      const second = await mark('14:46');
      await expectNew(1, first);
      await expectNew(1, second);
    });

    it('ngày nằm ngoài khoảng học của lớp: không phải ô cố định, đoán như trước', async () => {
      await m('ClassEntity').updateOne(
        { _id: lop },
        { endDate: vnDateTime(addDaysToDateKey(DATE, -1)) },
      );
      const exam = await session(EXAM, { type: 'exam' });
      await expectOnly(await mark('14:46'), exam, '14:39');
    });
  });

  describe('ô đang có buổi giữ', () => {
    it('buổi thường xê dịch trong ô: vào buổi đó dù có buổi khác gần giờ hơn', async () => {
      const shifted = await session(at('14:46', '16:16'));
      await call('patch', `/sessions/${shifted}`, at('15:10', '16:16')).expect(
        200,
      );
      const res = await mark('14:46');
      expect(res.body.matchedBy).toBe('fallback');
      await expectOnly(res, shifted, '15:10');
      await session(EXAM, { type: 'exam' });
      await expectOnly(await mark('14:46'), shifted, '15:10');
      expect(await sessions()).toBe(2);
    });

    it('admin dời buổi sang giờ khác trong ngày ngay sau khi request của GV đọc: vẫn vào buổi đó', async () => {
      const shifted = await session(at('15:10', '16:16'));
      afterFirstRead(() =>
        call('patch', `/sessions/${shifted}`, at('19:00', '20:30')).expect(200),
      );
      await expectOnly(await mark('14:46'), shifted, '15:10');
    });

    it('một buổi trùm hai ca: gửi giờ ca nào cũng vào buổi đó', async () => {
      const long = await session(at('14:46', '17:46'));
      await session(at('18:00', '19:00'), { type: 'makeup' });
      await expectOnly(await mark('16:16'), long, '14:46');
      expect(await sessions()).toBe(2);
    });

    it('ô có hai buổi thường xê dịch: vào buổi gần giờ hơn và gắn cờ xem lại', async () => {
      const fixedStart = vnDateTime(DATE, '14:46').toISOString();
      const near = await session(at('15:00', '15:30'), { fixedStart });
      await session(at('15:30', '16:10'), { fixedStart });
      await session(EXAM, { type: 'exam' });
      const res = await mark('14:46').expect(201);
      expect(res.body).toMatchObject({
        sessionId: near,
        matchedBy: 'ambiguous',
        needsReview: true,
      });
      expect(await marked()).toEqual([near]);
    });

    it.each([
      ['trong ngày', at('19:00', '20:30')],
      ['sang ngày khác', at('19:00', '20:30', NEXT_DATE)],
    ])(
      'GV xin dời %s, chưa duyệt: vào buổi đang xin dời, báo theo giờ đã duyệt; từ chối thì còn nguyên điểm danh',
      async (_name, to) => {
        const id14 = await session(at('14:46', '16:16'));
        await session(EXAM, { type: 'exam' });
        const asked = await call('patch', `/sessions/${id14}`, to, 'gv');
        expect(asked.body.status).toBe('pending');
        const res = await mark('14:46');
        // HS và PH vẫn thấy giờ đã duyệt 14:46, đúng giờ gửi lên, nên là exact.
        expect(res.body).toMatchObject({
          startTime: '14:46',
          matchedBy: 'exact',
        });
        expect(JSON.stringify(res.body)).not.toContain('moveRequest');
        await expectOnly(res, id14, '14:46');
        expect(await sessions()).toBe(2);
        const back = await call('patch', `/sessions/${id14}`, {
          status: 'cancelled',
        }).expect(200);
        expect(back.body).toMatchObject({
          status: 'approved',
          ...at('14:46', '16:16'),
        });
        expect(await marked()).toEqual([id14]);
      },
    );

    it('buổi đang xin dời sang ngày khác không tính là buổi của ngày này khi giờ gửi lên không phải ô cố định', async () => {
      const id14 = await session(at('14:46', '16:16'));
      const exam = await session(EXAM, { type: 'exam' });
      await call(
        'patch',
        `/sessions/${id14}`,
        at('19:00', '20:30', NEXT_DATE),
        'gv',
      ).expect(200);
      await expectOnly(await mark('19:00'), exam, '14:39');
      await expectOnly(await mark(), exam, '14:39');
    });

    it('buổi của ngày khác đang xin dời vào ô: vào buổi đó, báo theo giờ của ngày điểm danh', async () => {
      const other = await session(at('08:00', '09:30', NEXT_DATE));
      await call(
        'patch',
        `/sessions/${other}`,
        at('15:10', '16:16'),
        'gv',
      ).expect(200);
      await expectOnly(await mark('14:46'), other, '15:10');
    });

    it('buổi kiểm tra đúng giờ của ô: vào buổi kiểm tra như trước', async () => {
      const exam = await session(at('14:46', '15:30'), { type: 'exam' });
      const res = await mark('14:46');
      expect(res.body.matchedBy).toBe('exact');
      await expectOnly(res, exam, '14:46');
      expect(await sessions()).toBe(1);
    });
  });

  describe('ô đã nghỉ hoặc đã dời đi => 409, không tạo lại buổi', () => {
    it.each([
      ['cho nghỉ', { status: 'cancelled' }],
      ['dời sang ngày khác', at('14:46', '16:16', NEXT_DATE)],
    ])('%s, ngày đó còn buổi kiểm tra', async (_name, change) => {
      const off = await session(at('14:46', '16:16'));
      await session(EXAM, { type: 'exam' });
      await call('patch', `/sessions/${off}`, change).expect(200);
      const before = await sessions();
      await expectRefused(await mark('14:46'), 409);
      expect(await sessions()).toBe(before);
    });

    it('nghỉ rồi xếp buổi mới xê dịch trong ô: giờ cũ vẫn là giờ đã nghỉ', async () => {
      await session(at('14:46', '16:16'), { status: 'cancelled' });
      await session(at('15:00', '16:16'));
      await expectRefused(await mark('14:46'), 409);
    });

    it('GV xin dời sang ngày khác, admin cho nghỉ luôn ô cũ', async () => {
      const asking = await session(at('14:46', '16:16'));
      await call(
        'patch',
        `/sessions/${asking}`,
        at('19:00', '20:30', NEXT_DATE),
        'gv',
      ).expect(200);
      await call('post', '/sessions/skip-occurrence', {
        classId: lop,
        date: DATE,
        startTime: '14:46',
        reason: 'Nghỉ lễ',
      }).expect(201);
      await expectRefused(await mark('14:46'), 409);
    });

    it('buổi trùm hai ca đã nghỉ: ca sau cũng nghỉ', async () => {
      await session(at('14:46', '17:46'), { status: 'cancelled' });
      await expectRefused(await mark('16:16'), 409);
      await session(EXAM, { type: 'exam' });
      await expectRefused(await mark('16:16'), 409);
      expect(await sessions()).toBe(2);
    });
  });

  describe('GV dạy thay', () => {
    beforeEach(() =>
      session(at('19:00', '20:30'), { type: 'makeup', teacherId: id.thay }),
    );

    it('gửi giờ ô cố định chưa có buổi => 404, không tạo buổi, không ghi vào buổi dạy thay', async () => {
      await expectRefused(await mark('14:46', 'thay'), 404);
      expect(await sessions()).toBe(1);
    });

    it('ô do buổi xê dịch của GV khác giữ => 404; của mình thì vào đúng buổi', async () => {
      const shifted = await session(at('15:00', '16:16'));
      await expectRefused(await mark('14:46', 'thay'), 404);
      await m('Session').updateOne({ _id: shifted }, { teacherId: id.thay });
      await expectOnly(await mark('14:46', 'thay'), shifted, '15:00');
      expect(await sessions()).toBe(2);
    });

    it('ô có buổi của mình và buổi của GV khác: vào buổi của mình', async () => {
      const fixedStart = vnDateTime(DATE, '14:46').toISOString();
      await session(at('14:50', '15:30'), { fixedStart });
      const own = await session(at('15:30', '16:10'), {
        fixedStart,
        teacherId: id.thay,
      });
      await expectOnly(await mark('14:46', 'thay'), own, '15:30');
    });

    it('buổi bù mình dạy thay đã nghỉ, ngày đó không còn buổi nào => 409', async () => {
      await m('Session').updateMany({}, { status: 'cancelled' });
      await expectRefused(await mark('19:00', 'thay'), 409);
    });

    it('buổi mình dạy thay đang xin dời sang ngày khác: giờ đã duyệt vẫn vào được', async () => {
      await m('Session').deleteMany({});
      const own = await session(at('14:46', '16:16'), { teacherId: id.thay });
      await call(
        'patch',
        `/sessions/${own}`,
        at('19:00', '20:30', NEXT_DATE),
        'thay',
      ).expect(200);
      await expectOnly(await mark('14:46', 'thay'), own, '14:46');
    });
  });

  it('giờ không khớp ô nào, hoặc không gửi giờ: đoán như trước, không tạo buổi', async () => {
    const exam = await session(EXAM, { type: 'exam' });
    for (const time of ['14:50', undefined]) {
      const res = await mark(time);
      expect(res.body.matchedBy).toBe('fallback');
      await expectOnly(res, exam, '14:39');
    }
    const late = await session(at('17:50', '18:30'), { type: 'makeup' });
    const guess = await mark('17:30').expect(201);
    expect(guess.body).toMatchObject({
      sessionId: late,
      matchedBy: 'ambiguous',
      needsReview: true,
    });
    expect(await sessions()).toBe(2);
    expect(vnTimeKey(guess.body.session.startTime as string)).toBe('17:50');
  });
});
