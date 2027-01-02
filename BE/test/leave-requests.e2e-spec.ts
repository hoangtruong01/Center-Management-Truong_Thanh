/** Đơn xin nghỉ học (ATT-01): gửi, xem, huỷ, duyệt, từ chối, ảnh kèm, chống trùng. */
import './marking-always-open';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { mkdtempSync, readdirSync, rmSync } from 'fs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AttendanceService } from '../src/attendance/attendance.service';
import { UserRole } from '../src/common/enums/role.enum';
import { AppValidationPipe } from '../src/common/validation';
import { LeaveImagesService } from '../src/leave-requests/leave-images.service';
import { LeaveRequestsService } from '../src/leave-requests/leave-requests.service';
import { LEAVE_LESSON_INDEX_NAME } from '../src/leave-requests/schemas/leave-request.schema';
import { pushTextFor } from '../src/push/push.service';
import {
  addDaysToDateKey,
  vnDateKey,
  vnDateTime,
  vnDayOfWeek,
} from '../src/utils/vn-time';

const TODAY = vnDateKey(new Date());
const day = (n: number) => addDaysToDateKey(TODAY, n);
const at = (n: number, time: string) => vnDateTime(day(n), time).toISOString();
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(20, 1),
]);
const HOUR = 3600 * 1000;

describe('Đơn xin nghỉ học (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let dir: string;
  const id: Record<string, string> = {};
  const token: Record<string, string> = {};
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const send = (
    who: string,
    method: 'get' | 'post' | 'delete',
    url: string,
    body?: object,
  ) => {
    const http = request(app.getHttpServer());
    const req = http[method](`/leave-requests${url}`).set(
      'Authorization',
      `Bearer ${token[who]}`,
    );
    return body ? req.send(body) : req;
  };
  const lesson = (startTime: string, lop = 'toan', sessionId?: string) => ({
    classId: id[lop],
    startTime,
    ...(sessionId ? { sessionId } : {}),
  });
  const create = (lessons: object[], extra: object = {}, who = 'ph') =>
    send(who, 'post', '', {
      studentId: id.hs,
      lessons,
      reason: 'sick',
      ...extra,
    });
  /** Đơn đang chờ cho buổi Toán ngày mai. */
  const pending = async () => {
    const res = await create([lesson(at(1, '18:00'))]);
    expect(res.status).toBe(201);
    return res.body.requests[0]._id as string;
  };
  const upload = (
    who = 'ph',
    content: Buffer = PNG,
    name = 'giấy khám.png',
    type = 'image/png',
  ) =>
    send(who, 'post', '/images').attach('file', content, {
      filename: name,
      contentType: type,
    });
  const lessons = async (who = 'ph', from = day(0), to = day(13)) => {
    const res = await send(
      who,
      'get',
      `/lessons?studentId=${id.hs}&from=${from}&to=${to}`,
    );
    expect(res.status).toBe(200);
    return res.body as any[];
  };
  const lessonAt = async (startTime: string) =>
    (await lessons()).find((l) => l.startTime === startTime);
  const session = async (startTime: string, extra: object = {}) =>
    String(
      (
        await m('Session').create({
          classId: id.toan,
          status: 'approved',
          startTime,
          endTime: new Date(+new Date(startTime) + 1.5 * HOUR),
          ...extra,
        })
      )._id,
    );
  const expectError = (res: request.Response, status: number, code?: string) =>
    expect([res.status, res.body.code]).toEqual([status, code]);
  const total = () => m('LeaveRequest').countDocuments();

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'leave-'));
    process.env.LEAVE_FILES_DIR = dir;
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    // Như production: mongoose không tự tạo index, chỉ module này tự tạo index của nó.
    process.env.MONGO_AUTO_INDEX = 'false';
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();
    const passwordHash = await bcrypt.hash('Test123!', 4);
    for (const [key, role] of [
      ['admin', 'admin'],
      ['gv', 'teacher'],
      ['gvkhac', 'teacher'],
      ['thay', 'teacher'],
      ['hs', 'student'],
      ['hskhac', 'student'],
      ['ph', 'parent'],
      ['me', 'parent'],
      ['phkhac', 'parent'],
    ]) {
      const email = `${key}@leave.test`;
      const children =
        key === 'phkhac' ? [id.hskhac] : role === 'parent' ? [id.hs] : [];
      const doc = await m('User').create({
        name: key,
        email,
        role,
        status: 'active',
        passwordHash,
        childrenIds: children,
        ...(key === 'ph' ? { phone: '0900000001' } : {}),
      });
      id[key] = String(doc._id);
      token[key] = (
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email, password: 'Test123!' })
      ).body.accessToken as string;
    }
    for (const key of ['cs1', 'cs2']) {
      id[key] = String(
        (await m('Branch').create({ name: key, address: 'x' }))._id,
      );
    }
  });

  beforeEach(async () => {
    for (const name of [
      'Session',
      'ClassEntity',
      'LeaveRequest',
      'LeaveImage',
      'Attendance',
      'Notification',
      'ApprovalRequest',
    ]) {
      await m(name).deleteMany({});
    }
    const schedule = (n: number, startTime: string, endTime: string) => ({
      dayOfWeek: vnDayOfWeek(day(n)),
      startTime,
      endTime,
      room: 'P1',
    });
    for (const [key, extra] of [
      [
        'toan',
        {
          teacherId: id.gv,
          branchId: id.cs1,
          studentIds: [id.hs, id.hskhac],
          schedule: [
            schedule(1, '18:00', '19:30'),
            schedule(4, '18:00', '19:30'),
          ],
        },
      ],
      [
        'anh',
        {
          teacherId: id.gvkhac,
          branchId: id.cs2,
          studentIds: [id.hs],
          schedule: [schedule(2, '08:00', '09:30')],
        },
      ],
      ['van', { teacherId: id.gvkhac, studentIds: [id.hskhac], schedule: [] }],
    ] as Array<[string, object]>) {
      id[key] = String(
        (await m('ClassEntity').create({ name: key, ...extra }))._id,
      );
    }
  });

  afterAll(async () => {
    delete process.env.MONGO_AUTO_INDEX;
    delete process.env.LEAVE_FILES_DIR;
    if (app) await app.close();
    if (mongo) await mongo.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  it('server tự tạo index của hai bộ dữ liệu mới, không đụng bộ cũ', async () => {
    const names = async (model: string) =>
      (await m(model).collection.indexes()).map((i) => i.name);
    expect(await names('LeaveRequest')).toContain(LEAVE_LESSON_INDEX_NAME);
    expect((await names('LeaveImage')).length).toBeGreaterThan(1);
    expect(await names('User')).toEqual(['_id_']);
  });

  it('không tạo được index: ghi log, server vẫn khởi động', async () => {
    const spy = jest
      .spyOn(m('LeaveRequest'), 'createIndexes')
      .mockRejectedValueOnce(new Error('mất kết nối'));
    await expect(
      app.get(LeaveRequestsService).onApplicationBootstrap(),
    ).resolves.toBeUndefined();
    spy.mockRestore();
  });

  describe('buổi chọn được', () => {
    it('gộp ô lịch tuần và buổi thật của mọi lớp em học', async () => {
      const sid = await session(at(1, '18:00'));
      const list = await lessons('ph', day(1), day(4));
      expect(list.map((l) => [l.className, l.startTime, l.sessionId])).toEqual([
        ['toan', at(1, '18:00'), sid],
        ['anh', at(2, '08:00'), null],
        ['toan', at(4, '18:00'), null],
      ]);
      expect(list[1]).toEqual({
        classId: id.anh,
        className: 'anh',
        teacherName: 'gvkhac',
        room: 'P1',
        startTime: at(2, '08:00'),
        endTime: at(2, '09:30'),
        sessionId: null,
        type: 'regular',
        canRequest: true,
        blockedReason: null,
        leave: null,
      });
    });

    it('buổi đã nghỉ, buổi chờ duyệt, buổi quá 2 giờ thì không chọn được', async () => {
      await session(at(1, '18:00'), { status: 'cancelled' });
      await session(at(2, '14:00'), { status: 'pending', type: 'makeup' });
      const late = new Date(Date.now() - 2 * HOUR - 60_000).toISOString();
      await session(late, { type: 'makeup' });
      const early = new Date(Date.now() - 2 * HOUR + 60_000).toISOString();
      await session(early, { type: 'exam' });
      const list = await lessons('ph', day(-1), day(2));
      const reasonOf = (t: string) => {
        const l = list.find((x) => x.startTime === t);
        return [l.canRequest, l.blockedReason];
      };
      expect(reasonOf(at(1, '18:00'))).toEqual([false, 'CANCELLED']);
      expect(reasonOf(at(2, '14:00'))).toEqual([false, 'NOT_APPROVED']);
      expect(reasonOf(late)).toEqual([false, 'TOO_LATE']);
      expect(reasonOf(early)).toEqual([true, null]);
    });

    it('buổi GV xin dời mà chưa duyệt vẫn hiện ở giờ đã duyệt', async () => {
      await session(at(3, '18:00'), {
        status: 'pending',
        moveRequest: {
          startTime: at(1, '18:00'),
          endTime: at(1, '19:30'),
          type: 'regular',
          requestedBy: id.gv,
          requestedAt: new Date(),
        },
      });
      const list = await lessons('ph', day(1), day(3));
      expect(
        list
          .filter((l) => l.className === 'toan')
          .map((l) => [l.startTime, l.canRequest]),
      ).toEqual([[at(1, '18:00'), true]]);
    });

    it('học sinh xem được lịch của mình nhưng không chọn được buổi', async () => {
      const requestId = await pending();
      const res = await send(
        'hs',
        'get',
        `/lessons?from=${day(1)}&to=${day(1)}`,
      );
      expect(res.body).toHaveLength(1);
      expect(res.body[0]).toMatchObject({
        canRequest: false,
        blockedReason: 'HAS_REQUEST',
        leave: { requestId, status: 'pending', reason: 'sick' },
      });
    });

    it.each([
      ['thiếu ngày', ''],
      ['ngày không có thật', 'from=2026-02-30&to=2026-03-02'],
      ['ngược', `from=${day(2)}&to=${day(1)}`],
      ['quá 45 ngày', `from=${day(0)}&to=${day(45)}`],
    ])('khoảng ngày sai (%s): 400', async (_, query) => {
      expectError(
        await send('ph', 'get', `/lessons?studentId=${id.hs}&${query}`),
        400,
        'LEAVE_INVALID_RANGE',
      );
    });

    it('con người khác: 404; giáo viên, admin: 403', async () => {
      const url = `/lessons?studentId=${id.hs}&from=${day(0)}&to=${day(1)}`;
      expect((await send('phkhac', 'get', url)).status).toBe(404);
      expect((await send('hskhac', 'get', url)).status).toBe(404);
      expect((await send('gv', 'get', url)).status).toBe(403);
      expect((await send('admin', 'get', url)).status).toBe(403);
    });
  });

  describe('gửi đơn', () => {
    it('nhiều lớp: mỗi lớp một đơn, không tạo bản ghi buổi', async () => {
      const res = await create(
        [
          lesson(at(1, '18:00')),
          lesson(at(2, '08:00'), 'anh'),
          lesson(at(4, '18:00')),
        ],
        { reason: 'family', note: '  Về quê  ' },
      );
      expect(res.status).toBe(201);
      const byClass = Object.fromEntries(
        res.body.requests.map((r: any) => [r.class.name, r]),
      );
      expect(Object.keys(byClass).sort()).toEqual(['anh', 'toan']);
      expect(byClass.toan).toMatchObject({
        status: 'pending',
        student: { _id: id.hs, name: 'hs' },
        branch: { name: 'cs1' },
        teacher: { name: 'gv' },
        sender: { name: 'ph', phone: null },
        reason: 'family',
        note: 'Về quê',
        canCancel: true,
        canReview: false,
        lessons: [
          { startTime: at(1, '18:00'), sessionId: null, state: 'active' },
          { startTime: at(4, '18:00'), sessionId: null, state: 'active' },
        ],
      });
      expect(byClass.anh.lessons).toHaveLength(1);
      expect(await m('Session').countDocuments()).toBe(0);
    });

    it('một buổi hỏng thì không tạo đơn nào, ảnh vẫn dùng lại được', async () => {
      await session(at(2, '08:00'), { classId: id.anh, status: 'cancelled' });
      const image = (await upload()).body._id;
      const res = await create(
        [lesson(at(1, '18:00')), lesson(at(2, '08:00'), 'anh')],
        { imageIds: [image] },
      );
      expectError(res, 409, 'LEAVE_LESSON_UNAVAILABLE');
      expect(res.body.lessons).toEqual([
        { classId: id.anh, startTime: at(2, '08:00') },
      ]);
      expect(await total()).toBe(0);
      const again = await create([lesson(at(1, '18:00'))], {
        imageIds: [image],
      });
      expect(again.status).toBe(201);
    });

    it('lỗi khi đang ghi đơn thứ hai: gỡ đơn thứ nhất, trả lại ảnh', async () => {
      const image = (await upload()).body._id;
      const model = m('LeaveRequest');
      const insertMany = model.insertMany.bind(model);
      const spy = jest
        .spyOn(model, 'insertMany')
        .mockImplementationOnce(async (docs: any) => {
          await insertMany([docs[0]]);
          throw new Error('mất kết nối');
        });
      const body = [lesson(at(1, '18:00')), lesson(at(2, '08:00'), 'anh')];
      expect((await create(body, { imageIds: [image] })).status).toBe(500);
      spy.mockRestore();
      expect(await total()).toBe(0);
      const again = await create(body, { imageIds: [image] });
      expect(again.status).toBe(201);
      expect(again.body.requests).toHaveLength(2);
    });

    it('chỉ phụ huynh gửi được, và chỉ cho con mình, ở lớp con học', async () => {
      const body = [lesson(at(1, '18:00'))];
      for (const who of ['hs', 'gv', 'admin']) {
        expect((await create(body, {}, who)).status).toBe(403);
      }
      expect((await create(body, {}, 'phkhac')).status).toBe(404);
      expect((await create([lesson(at(1, '18:00'), 'van')])).status).toBe(404);
      expect(await total()).toBe(0);
    });

    it('kiểm nội dung đơn', async () => {
      expectError(await create([]), 400, 'LEAVE_NO_LESSONS');
      expectError(
        await create([lesson(at(1, '18:00'))], { reason: 'other', note: ' ' }),
        400,
        'LEAVE_NOTE_REQUIRED',
      );
      expectError(
        await create([lesson(at(1, '18:00')), lesson(at(15, '18:00'))]),
        400,
        'LEAVE_TOO_LONG',
      );
      expectError(
        await create([lesson(at(1, '18:00'))], { reason: 'lười' }),
        400,
        'VALIDATION_FAILED',
      );
      expectError(
        await create([lesson(at(1, '17:00'))]),
        409,
        'LEAVE_LESSON_UNAVAILABLE',
      );
      const fits = await create([
        lesson(at(1, '18:00')),
        lesson(at(11, '18:00')),
      ]);
      expect(fits.status).toBe(201);
    });

    it('học sinh đã lưu trữ: 409', async () => {
      await m('User').updateOne({ _id: id.hs }, { archivedAt: new Date() });
      const res = await create([lesson(at(1, '18:00'))]);
      await m('User').updateOne({ _id: id.hs }, { archivedAt: null });
      expectError(res, 409, 'RECORD_ARCHIVED');
    });

    it('muộn nhất 2 giờ sau khi buổi bắt đầu, kể cả khi đã qua nửa đêm', async () => {
      const service = app.get(LeaveRequestsService);
      const startTime = vnDateTime(day(1), '23:00');
      const sid = await session(startTime.toISOString(), { type: 'makeup' });
      const go = (now: Date) =>
        service.create(
          {
            id: id.ph,
            role: UserRole.Parent,
            branchId: null,
            childrenIds: [id.hs],
            childEmail: null,
          },
          {
            studentId: id.hs,
            lessons: [{ classId: id.toan, startTime, sessionId: sid }],
            reason: 'sick' as any,
          },
          now,
        );
      await expect(
        go(new Date(+vnDateTime(day(2), '01:00') + 1)),
      ).rejects.toMatchObject({ response: { code: 'LEAVE_TOO_LATE' } });
      expect((await go(vnDateTime(day(2), '01:00'))).requests).toHaveLength(1);
    });
  });

  describe('không có hai đơn cho cùng một buổi', () => {
    const body = () => [lesson(at(1, '18:00'))];

    it.each(['pending', 'approved'])('đơn trước %s: 409', async (status) => {
      const first = await pending();
      if (status === 'approved') await send('gv', 'post', `/${first}/approve`);
      const res = await create([...body(), lesson(at(4, '18:00'))], {}, 'me');
      expectError(res, 409, 'LEAVE_DUPLICATE');
      expect(res.body.lessons).toEqual([
        { classId: id.toan, startTime: at(1, '18:00') },
      ]);
      expect(await total()).toBe(1);
    });

    it('đơn trước đã huỷ hoặc bị từ chối: gửi lại được', async () => {
      await send('ph', 'post', `/${await pending()}/cancel`);
      const second = await pending();
      await send('gv', 'post', `/${second}/reject`, { reason: 'Kiểm tra' });
      expect(await lessonAt(at(1, '18:00'))).toMatchObject({
        canRequest: true,
        leave: { requestId: second, status: 'rejected' },
      });
      expect((await create(body())).status).toBe(201);
    });

    it('ô lịch tuần được tạo thành buổi sau khi gửi đơn: vẫn là một buổi', async () => {
      const first = await pending();
      const sid = await session(at(1, '18:00'));
      expect(await lessonAt(at(1, '18:00'))).toMatchObject({
        sessionId: sid,
        blockedReason: 'HAS_REQUEST',
        leave: { requestId: first },
      });
      expectError(
        await create([lesson(at(1, '18:00'), 'toan', sid)]),
        409,
        'LEAVE_DUPLICATE',
      );
      // Khoá giống nhau nên index cũng chặn khi bước kiểm trước bị lọt.
      const service = app.get(LeaveRequestsService);
      const spy = jest
        .spyOn(service as any, 'takenLessons')
        .mockResolvedValueOnce([]);
      expectError(
        await create([lesson(at(1, '18:00'), 'toan', sid)]),
        409,
        'LEAVE_DUPLICATE',
      );
      spy.mockRestore();
      expect(await total()).toBe(1);
    });

    it('gửi trước cho buổi thật, buổi đổi giờ trong ô: vẫn là một buổi', async () => {
      const sid = await session(at(1, '18:00'));
      const first = (await create([lesson(at(1, '18:00'), 'toan', sid)])).body
        .requests[0]._id;
      await m('Session').updateOne(
        { _id: sid },
        {
          startTime: at(1, '18:30'),
          endTime: at(1, '20:00'),
          fixedStart: at(1, '18:00'),
        },
      );
      expectError(
        await create([lesson(at(1, '18:30'), 'toan', sid)]),
        409,
        'LEAVE_DUPLICATE',
      );
      const view = (await send('ph', 'get', `/${first}`)).body;
      expect(view.lessons).toEqual([
        {
          startTime: at(1, '18:30'),
          endTime: at(1, '20:00'),
          sessionId: sid,
          state: 'active',
        },
      ]);
    });

    it('10 lượt gửi cùng lúc: đúng một đơn, không còn ảnh bị giữ', async () => {
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          create(
            [...body(), lesson(at(2, '08:00'), 'anh')],
            {},
            i % 2 ? 'ph' : 'me',
          ),
        ),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      results
        .filter((r) => r.status !== 201)
        .forEach((r) => expectError(r, 409, 'LEAVE_DUPLICATE'));
      expect(await total()).toBe(2);
    });
  });

  describe('buổi thay đổi sau khi gửi đơn', () => {
    const stateOf = async (requestId: string) =>
      (await send('ph', 'get', `/${requestId}`)).body.lessons[0];

    it('cho nghỉ: cancelled', async () => {
      const first = await pending();
      await session(at(1, '18:00'), { status: 'cancelled' });
      expect((await stateOf(first)).state).toBe('cancelled');
    });

    it('dời sang giờ khác trong ngày: đơn đi theo', async () => {
      const first = await pending();
      const moved = await session(at(1, '20:00'));
      await session(at(1, '18:00'), {
        status: 'cancelled',
        movedToSessionId: moved,
        oldSlotOf: moved,
      });
      expect(await stateOf(first)).toMatchObject({
        startTime: at(1, '20:00'),
        sessionId: moved,
        state: 'active',
      });
      expect(await lessonAt(at(1, '20:00'))).toMatchObject({
        blockedReason: 'HAS_REQUEST',
      });
    });

    it('dời sang ngày khác: đơn không đi theo, gửi được đơn mới', async () => {
      const sid = await session(at(1, '18:00'));
      const first = (await create([lesson(at(1, '18:00'), 'toan', sid)])).body
        .requests[0]._id;
      await m('Session').updateOne(
        { _id: sid },
        { startTime: at(3, '18:00'), endTime: at(3, '19:30') },
      );
      await session(at(1, '18:00'), {
        status: 'cancelled',
        movedToSessionId: sid,
        oldSlotOf: sid,
      });
      expect(await stateOf(first)).toMatchObject({
        startTime: at(1, '18:00'),
        state: 'moved',
      });
      expect(await lessonAt(at(3, '18:00'))).toMatchObject({
        canRequest: true,
        leave: null,
      });
      const res = await create([lesson(at(3, '18:00'), 'toan', sid)]);
      expect(res.status).toBe(201);
    });
  });

  describe('xem đơn', () => {
    it('mỗi người chỉ thấy phần của mình', async () => {
      const image = (await upload()).body._id;
      const created = await create([lesson(at(1, '18:00'))], {
        note: 'Sốt',
        imageIds: [image],
      });
      const requestId = created.body.requests[0]._id;
      const get = (who: string) => send(who, 'get', `/${requestId}`);
      const images = [
        {
          _id: image,
          fileName: 'giấy khám.png',
          mimeType: 'image/png',
          size: PNG.length,
        },
      ];
      expect((await get('ph')).body).toMatchObject({ note: 'Sốt', images });
      expect((await get('me')).body).toMatchObject({
        note: 'Sốt',
        images: [],
        canCancel: false,
      });
      for (const who of ['gv', 'admin']) {
        expect((await get(who)).body).toMatchObject({
          note: 'Sốt',
          images,
          sender: { phone: '0900000001' },
          canReview: true,
          canCancel: false,
        });
      }
      await send('gv', 'post', `/${requestId}/reject`, { reason: 'Kiểm tra' });
      expect((await get('hs')).body).toMatchObject({
        status: 'rejected',
        reason: 'sick',
        note: null,
        images: [],
        rejectReason: null,
        sender: { phone: null },
        canCancel: false,
        canReview: false,
      });
      expect((await get('me')).body.rejectReason).toBe('Kiểm tra');
      for (const who of ['phkhac', 'hskhac', 'gvkhac']) {
        expect((await get(who)).status).toBe(404);
      }
    });

    it('danh sách, bộ lọc, số đơn chờ', async () => {
      await create([lesson(at(1, '18:00')), lesson(at(2, '08:00'), 'anh')]);
      const other = await create(
        [lesson(at(1, '18:00'))],
        { studentId: id.hskhac },
        'phkhac',
      );
      await send('gv', 'post', `/${other.body.requests[0]._id}/approve`);
      const count = async (who: string, query = '') => {
        const res = await send(who, 'get', query);
        expect(res.status).toBe(200);
        expect(res.body.items).toHaveLength(res.body.total);
        return res.body.total as number;
      };
      expect(await count('admin')).toBe(3);
      expect(await count('admin', '?status=pending')).toBe(2);
      expect(await count('admin', '?status=closed')).toBe(1);
      expect(await count('admin', `?branchId=${id.cs1}`)).toBe(2);
      expect(await count('admin', `?classId=${id.anh}`)).toBe(1);
      expect(await count('gv')).toBe(2);
      expect(await count('gv', `?classId=${id.anh}`)).toBe(0);
      expect(await count('gvkhac')).toBe(1);
      expect(await count('thay')).toBe(0);
      expect(await count('ph')).toBe(2);
      expect(await count('ph', `?studentId=${id.hskhac}`)).toBe(0);
      expect(await count('hs')).toBe(2);
      const pendingOf = async (who: string) =>
        (await send(who, 'get', '/pending-count')).body.count;
      expect(await pendingOf('admin')).toBe(2);
      expect(await pendingOf('gv')).toBe(1);
      expect((await send('ph', 'get', '/pending-count')).status).toBe(403);
      const page2 = await send('admin', 'get', '?page=2&limit=2');
      expect(page2.body).toMatchObject({ total: 3, page: 2, limit: 2 });
      expect(page2.body.items).toHaveLength(1);
    });
  });

  describe('huỷ, duyệt, từ chối', () => {
    it('giáo viên của lớp hoặc admin bất kỳ duyệt được', async () => {
      for (const who of ['gv', 'admin']) {
        const requestId = await pending();
        const res = await send(who, 'post', `/${requestId}/approve`);
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({
          status: 'approved',
          reviewedBy: { _id: id[who], name: who },
          canReview: false,
        });
        await m('LeaveRequest').deleteMany({});
      }
    });

    it('giáo viên lớp khác, giáo viên dạy thay, phụ huynh, học sinh không duyệt được', async () => {
      await session(at(1, '18:00'), { teacherId: id.thay });
      const requestId = await pending();
      for (const act of ['approve', 'reject']) {
        const go = async (who: string) =>
          (
            await send(
              who,
              'post',
              `/${requestId}/${act}`,
              act === 'reject' ? { reason: 'x' } : undefined,
            )
          ).status;
        expect(await go('gvkhac')).toBe(404);
        expect(await go('thay')).toBe(404);
        expect(await go('ph')).toBe(403);
        expect(await go('hs')).toBe(403);
      }
    });

    it('từ chối phải có lý do', async () => {
      const requestId = await pending();
      for (const body of [{}, { reason: '  ' }]) {
        expectError(
          await send('gv', 'post', `/${requestId}/reject`, body),
          400,
          'LEAVE_REJECT_REASON_REQUIRED',
        );
      }
    });

    it('chỉ người gửi huỷ được, và chỉ khi đơn còn chờ', async () => {
      const requestId = await pending();
      const cancel = (who: string) => send(who, 'post', `/${requestId}/cancel`);
      expect((await cancel('me')).status).toBe(404);
      expect((await cancel('phkhac')).status).toBe(404);
      expect((await cancel('hs')).status).toBe(403);
      await send('gv', 'post', `/${requestId}/approve`);
      const res = await cancel('ph');
      expectError(res, 409, 'LEAVE_ALREADY_PROCESSED');
      expect(res.body).toMatchObject({
        status: 'approved',
        reviewedByName: 'gv',
        reviewedAt: expect.any(String),
      });
    });

    it.each([
      ['duyệt với từ chối', 'admin', 'reject'],
      ['duyệt với huỷ', 'ph', 'cancel'],
      ['hai người cùng duyệt', 'admin', 'approve'],
    ])('%s cùng lúc: chỉ một người được', async (_, who, act) => {
      for (let i = 0; i < 5; i++) {
        const requestId = await pending();
        const results = await Promise.all([
          send('gv', 'post', `/${requestId}/approve`),
          send(
            who,
            'post',
            `/${requestId}/${act}`,
            act === 'reject' ? { reason: 'Kiểm tra' } : undefined,
          ),
        ]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
        const winner = results.find((r) => r.status === 200)!.body;
        const doc = await m('LeaveRequest').findById(requestId).lean<any>();
        expect(doc.status).toBe(winner.status);
        // Cờ chống trùng luôn khớp trạng thái.
        expect(!!doc.active).toBe(winner.status === 'approved');
        expect(!!doc.rejectReason).toBe(winner.status === 'rejected');
        await m('LeaveRequest').deleteMany({});
      }
    });
  });

  describe('ảnh kèm đơn', () => {
    it('kiểm loại theo nội dung, không theo đuôi', async () => {
      expectError(
        await upload('ph', Buffer.from('<script>alert(1)</script>')),
        400,
        'LEAVE_IMAGE_INVALID',
      );
      const res = await upload('ph', PNG, 'x.html', 'text/html');
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        fileName: 'x.png',
        mimeType: 'image/png',
      });
      const got = await send('ph', 'get', `/images/${res.body._id}`);
      expect(got.headers['content-type']).toBe('image/png');
      expect(got.headers['x-content-type-options']).toBe('nosniff');
      expect(got.headers['cache-control']).toBe('private, no-store');
      expect(Buffer.compare(got.body, PNG)).toBe(0);
    });

    it('quá 5 MB, thiếu file, sai tên trường: 400 có mã', async () => {
      const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
      expectError(await upload('ph', big), 400, 'LEAVE_IMAGE_INVALID');
      expectError(
        await send('ph', 'post', '/images'),
        400,
        'LEAVE_IMAGE_INVALID',
      );
      expectError(
        await send('ph', 'post', '/images').attach('anh', PNG, 'a.png'),
        400,
        'LEAVE_IMAGE_INVALID',
      );
      expect((await upload('hs')).status).toBe(403);
    });

    it('tối đa 3 ảnh mỗi đơn, 10 ảnh chưa gửi mỗi người', async () => {
      const ids: string[] = [];
      for (let i = 0; i < 10; i++) ids.push((await upload()).body._id);
      expectError(await upload(), 400, 'LEAVE_TOO_MANY_IMAGES');
      expectError(
        await create([lesson(at(1, '18:00'))], { imageIds: ids.slice(0, 4) }),
        400,
        'LEAVE_TOO_MANY_IMAGES',
      );
      const ok = await create([lesson(at(1, '18:00'))], {
        imageIds: ids.slice(0, 3),
      });
      expect(ok.body.requests[0].images.map((x: any) => x._id)).toEqual(
        ids.slice(0, 3),
      );
      expect((await upload()).status).toBe(201);
    });

    it('không dùng được ảnh của người khác hoặc ảnh đã gửi', async () => {
      const mine = (await upload()).body._id;
      const hers = (await upload('me')).body._id;
      expectError(
        await create([lesson(at(1, '18:00'))], { imageIds: [mine, hers] }),
        400,
        'LEAVE_IMAGE_INVALID',
      );
      expect(await m('LeaveImage').countDocuments({ submissionId: null })).toBe(
        2,
      );
      const body = { imageIds: [mine] };
      expect((await create([lesson(at(1, '18:00'))], body)).status).toBe(201);
      expectError(
        await create([lesson(at(4, '18:00'))], body),
        400,
        'LEAVE_IMAGE_INVALID',
      );
    });

    it('chỉ người gửi, giáo viên của lớp trong đơn và admin xem được', async () => {
      const image = (await upload()).body._id;
      const see = async (who: string) =>
        (await send(who, 'get', `/images/${image}`)).status;
      expect(await see('gv')).toBe(404); // chưa gửi đơn
      await create([lesson(at(1, '18:00'))], { imageIds: [image] });
      for (const who of ['ph', 'gv', 'admin']) expect(await see(who)).toBe(200);
      for (const who of ['me', 'hs', 'phkhac', 'gvkhac', 'thay']) {
        expect(await see(who)).toBe(404);
      }
    });

    it('xoá ảnh chưa gửi; ảnh trong đơn thì không xoá được', async () => {
      const image = (await upload()).body._id;
      expect((await send('me', 'delete', `/images/${image}`)).status).toBe(404);
      expect((await send('ph', 'delete', `/images/${image}`)).status).toBe(200);
      expect(readdirSync(dir)).not.toContain(`${image}.png`);
      const used = (await upload()).body._id;
      await create([lesson(at(1, '18:00'))], { imageIds: [used] });
      expectError(
        await send('ph', 'delete', `/images/${used}`),
        400,
        'LEAVE_IMAGE_INVALID',
      );
      expect(readdirSync(dir)).toContain(`${used}.png`);
    });

    it('file mất trên ổ đĩa: ảnh 404 có mã riêng, đơn vẫn xem được', async () => {
      const image = (await upload()).body._id;
      const requestId = (
        await create([lesson(at(1, '18:00'))], { imageIds: [image] })
      ).body.requests[0]._id;
      rmSync(join(dir, `${image}.png`));
      expectError(
        await send('gv', 'get', `/images/${image}`),
        404,
        'LEAVE_IMAGE_MISSING',
      );
      expect((await send('gv', 'get', `/${requestId}`)).status).toBe(200);
    });

    it('dọn ảnh chưa gửi quá 24 giờ, giữ ảnh trong đơn', async () => {
      const old = (await upload()).body._id;
      const used = (await upload()).body._id;
      await create([lesson(at(1, '18:00'))], { imageIds: [used] });
      const images = app.get(LeaveImagesService);
      const later = (h: number) => new Date(Date.now() + h * HOUR);
      expect(await images.cleanUnused(later(23))).toBe(0);
      expect(await images.cleanUnused(later(25))).toBe(1);
      const files = readdirSync(dir);
      expect(files).not.toContain(`${old}.png`);
      expect(files).toContain(`${used}.png`);
    });
  });

  describe('điểm danh', () => {
    afterEach(() => {
      delete process.env.ATTENDANCE_CLOSE_AFTER_END_MINUTES;
    });
    const MIN = 60_000;
    const VANG = '⚠️ Cảnh báo vắng học';
    const attendance = () => app.get(AttendanceService);
    /** Quét lúc buổi của endedSession đã xong 35 phút, tức vừa khoá điểm danh. */
    const scan = () =>
      attendance().runAttendanceScan(new Date(Date.now() + 25 * MIN));
    /** Buổi Toán hôm nay, đã xong 10 phút trước. */
    const endedSession = (extra: object = {}) => {
      const start = new Date(Date.now() - 100 * MIN);
      return session(start.toISOString(), {
        type: 'makeup',
        endTime: new Date(Date.now() - 10 * MIN),
        ...extra,
      });
    };
    const leaveFor = async (sid: string) => {
      const { startTime } = await m('Session').findById(sid).lean<any>();
      const res = await create([lesson(startTime.toISOString(), 'toan', sid)]);
      expect(res.status).toBe(201);
      return res.body.requests[0]._id as string;
    };
    const approve = async (requestId: string) =>
      expect((await send('gv', 'post', `/${requestId}/approve`)).status).toBe(
        200,
      );
    const mark = (sessionId: string, status: string, who = 'gv') =>
      request(app.getHttpServer())
        .post('/attendance?notify=1')
        .set('Authorization', `Bearer ${token[who]}`)
        .send({ sessionId, studentId: id.hs, status });
    const read = async (who: string, url: string) => {
      const res = await request(app.getHttpServer())
        .get(`/attendance${url}`)
        .set('Authorization', `Bearer ${token[who]}`);
      expect(res.status).toBe(200);
      return res.body;
    };
    const record = (sessionId: string, studentId = id.hs) =>
      m('Attendance')
        .findOne({ sessionId, studentId })
        .select('+leaveRequestId +leaveReason')
        .lean<any>();
    const noticesTo = async (who: string) =>
      (await m('Notification').find({ userId: id[who] }).lean<any[]>()).map(
        (n) => n.title as string,
      );

    beforeEach(async () => {
      const enrolledAt = new Date(Date.now() - 90 * 24 * HOUR);
      await m('ClassEntity').updateOne(
        { _id: id.toan },
        {
          enrollments: [id.hs, id.hskhac].map((studentId) => ({
            studentId,
            enrolledAt,
            enrolledAtSource: 'exact',
          })),
        },
      );
    });

    it('đơn đã duyệt: GV bấm Vắng thành Có phép, không báo vắng', async () => {
      const sid = await endedSession();
      const requestId = await leaveFor(sid);
      await approve(requestId);
      // Duyệt đơn khi chưa điểm danh thì không ghi gì.
      expect(await m('Attendance').countDocuments()).toBe(0);
      const res = await mark(sid, 'absent');
      expect([res.status, res.body.status]).toEqual([201, 'excused']);
      const saved = await record(sid);
      expect(saved).toMatchObject({ status: 'excused', leaveReason: 'sick' });
      expect(String(saved.leaveRequestId)).toBe(requestId);
      expect(await noticesTo('ph')).not.toContain(VANG);
    });

    it.each(['present', 'late'])(
      'đơn đã duyệt mà em vẫn đến (%s): lưu đúng như GV bấm',
      async (status) => {
        const sid = await endedSession();
        await mark(sid, status);
        await approve(await leaveFor(sid));
        expect((await record(sid)).status).toBe(status);
        await mark(sid, 'absent');
        await mark(sid, status);
        const saved = await record(sid);
        expect(saved.status).toBe(status);
        expect(saved.leaveRequestId).toBeUndefined();
      },
    );

    it('đơn còn chờ: ghi vắng nhưng chưa báo; duyệt thì thành có phép', async () => {
      const sid = await endedSession();
      const requestId = await leaveFor(sid);
      expect((await mark(sid, 'absent')).body.status).toBe('absent');
      expect(await noticesTo('ph')).not.toContain(VANG);
      await approve(requestId);
      expect((await record(sid)).status).toBe('excused');
      expect(await noticesTo('ph')).not.toContain('Đính chính điểm danh');
    });

    it('đã báo vắng rồi mới có đơn được duyệt: gửi đính chính', async () => {
      const sid = await endedSession();
      await mark(sid, 'absent');
      expect(await noticesTo('ph')).toContain(VANG);
      await approve(await leaveFor(sid));
      expect((await record(sid)).status).toBe('excused');
      expect(await noticesTo('ph')).toContain('Đính chính điểm danh');
    });

    it('tự ghi vắng: em có đơn duyệt thành có phép, em khác vẫn vắng và được báo', async () => {
      const sid = await endedSession();
      await approve(await leaveFor(sid));
      await scan();
      await scan();
      expect(await record(sid)).toMatchObject({
        status: 'excused',
        source: 'auto',
        note: 'Nghỉ có phép theo đơn xin nghỉ.',
      });
      expect((await record(sid, id.hskhac)).status).toBe('absent');
      expect(await noticesTo('ph')).not.toContain(VANG);
      expect(await noticesTo('phkhac')).toContain(VANG);
    });

    it.each([
      ['còn chờ', 'pending', null, false],
      ['bị từ chối trước khi hết buổi', 'rejected', 30, true],
      ['bị từ chối khi hết buổi, còn trong khoảng chờ', 'rejected', 5, true],
      ['bị từ chối sau khi đã tính vắng', 'rejected', -22, false],
      ['đã huỷ', 'cancelled', null, true],
    ])(
      'tự ghi vắng, đơn %s: báo vắng đúng quy tắc',
      async (_, status, minutesAgo, alerted) => {
        const sid = await endedSession();
        const requestId = await leaveFor(sid);
        await m('LeaveRequest').updateOne(
          { _id: requestId },
          {
            $set: {
              status,
              ...(minutesAgo
                ? { reviewedAt: new Date(Date.now() - minutesAgo * MIN) }
                : {}),
            },
            ...(status === 'pending' ? {} : { $unset: { active: 1 } }),
          },
        );
        await scan();
        expect((await record(sid)).status).toBe('absent');
        expect((await noticesTo('ph')).includes(VANG)).toBe(alerted);
      },
    );

    it('lúc duyệt ghi điểm danh bị lỗi: đơn vẫn duyệt, lượt quét sau áp lại', async () => {
      const sid = await endedSession();
      const requestId = await leaveFor(sid);
      await mark(sid, 'absent');
      const spy = jest
        .spyOn(attendance(), 'applyApprovedLeave')
        .mockRejectedValueOnce(new Error('mất kết nối'));
      await approve(requestId);
      spy.mockRestore();
      expect((await record(sid)).status).toBe('absent');
      await attendance().runAttendanceScan();
      expect((await record(sid)).status).toBe('excused');
    });

    it('buổi dời sang ngày khác: đơn không đi theo; đổi giờ trong ngày: vẫn áp dụng', async () => {
      const sid = await session(at(1, '18:00'));
      await approve(await leaveFor(sid));
      await m('Session').updateOne(
        { _id: sid },
        { startTime: at(1, '19:00'), endTime: at(1, '20:30') },
      );
      expect((await mark(sid, 'absent')).body.status).toBe('excused');
      await m('Session').updateOne(
        { _id: sid },
        {
          startTime: at(2, '19:00'),
          endTime: at(2, '20:30'),
          type: 'makeup',
        },
      );
      expect((await mark(sid, 'absent')).body.status).toBe('absent');
    });

    it('buổi chưa điểm danh: mọi chỗ đọc đều tính là có phép', async () => {
      const sid = await endedSession();
      const requestId = await leaveFor(sid);
      await approve(requestId);
      expect(await read('ph', `/session/${sid}`)).toEqual([]); // chưa khoá điểm danh
      process.env.ATTENDANCE_CLOSE_AFTER_END_MINUTES = '5';
      const own = (await read('ph', `/session/${sid}`)) as any[];
      expect(own).toHaveLength(1);
      expect(own[0]).toMatchObject({
        status: 'excused',
        virtual: true,
        leaveRequestId: requestId,
        leaveReason: 'sick',
      });
      const [byStudent] = await read('ph', `?studentId=${id.hs}`);
      expect([byStudent.status, byStudent.leaveReason]).toEqual([
        'excused',
        'sick',
      ]);
      const stats = await read('ph', `/statistics?studentId=${id.hs}`);
      expect(stats).toMatchObject({ absent: 0, excused: 1, total: 1 });
      const summary = await read(
        'gv',
        `/class-summary?classId=${id.toan}&perStudent=1`,
      );
      expect(JSON.stringify(summary)).toContain('"excused":1');
      // Chỉ đọc, không ghi.
      expect(await m('Attendance').countDocuments()).toBe(0);
    });

    it('màn điểm danh: GV lớp thấy đơn, GV dạy thay chỉ biết em có phép', async () => {
      const sid = await endedSession({ teacherId: id.thay });
      const { startTime } = await m('Session').findById(sid).lean<any>();
      const requestId = await leaveFor(sid);
      const url = `/for-attendance?classId=${id.toan}&date=${vnDateKey(startTime)}`;
      const forDay = async (who: string) => {
        const res = await send(who, 'get', url);
        expect(res.status).toBe(200);
        return res.body as any[];
      };
      const inList = async (who: string) =>
        ((await read(who, `/session/${sid}/students`)) as any).students?.find(
          (s: any) => s.studentId === id.hs || s._id === id.hs,
        )?.leave;
      const row = (status: string) => ({
        studentId: id.hs,
        requestId,
        status,
        reason: 'sick',
        startTime: startTime.toISOString(),
        sessionId: sid,
      });
      expect(await forDay('gv')).toEqual([row('pending')]);
      expect(await forDay('admin')).toEqual([row('pending')]);
      expect(await forDay('thay')).toEqual([]);
      expect(await inList('gv')).toMatchObject({ status: 'pending' });
      expect(await inList('thay')).toBeNull();
      await approve(requestId);
      expect(await forDay('gv')).toEqual([row('approved')]);
      expect(await forDay('thay')).toEqual([
        { ...row('approved'), requestId: null, reason: null },
      ]);
      expect(await inList('thay')).toEqual({
        requestId: null,
        status: 'approved',
        reason: null,
      });
      await mark(sid, 'absent');
      const seen = (who: string) => read(who, `/session/${sid}`);
      const mine = (list: any[]) => list.find((r) => r.leaveReason);
      expect(mine(await seen('gv'))).toBeDefined();
      expect(mine(await seen('thay'))).toBeUndefined();
      expect((await send('gvkhac', 'get', url)).status).toBe(404);
      expect((await send('ph', 'get', url)).status).toBe(403);
      expect(
        (await send('gv', 'get', `/for-attendance?classId=${id.toan}&date=x`))
          .status,
      ).toBe(400);
    });

    it('ô lịch tuần chưa có bản ghi: vẫn thấy đơn trước khi điểm danh', async () => {
      const requestId = await pending();
      const res = await send(
        'gv',
        'get',
        `/for-attendance?classId=${id.toan}&date=${day(1)}`,
      );
      expect(res.body).toEqual([
        expect.objectContaining({ requestId, sessionId: null }),
      ]);
    });

    it.each([
      ['GV lưu Vắng', async (sid: string) => void (await mark(sid, 'absent'))],
      ['lượt quét tự động', () => scan()],
    ])(
      'duyệt đơn cùng lúc với %s: luôn là có phép, không báo vắng',
      async (_, act) => {
        for (let i = 0; i < 8; i++) {
          const sid = await endedSession();
          const requestId = await leaveFor(sid);
          await Promise.all([
            approve(requestId),
            new Promise((r) => setTimeout(r, i * 4)).then(() => act(sid)),
          ]);
          expect((await record(sid)).status).toBe('excused');
          expect(await noticesTo('ph')).not.toContain(VANG);
          for (const name of ['LeaveRequest', 'Session', 'Attendance']) {
            await m(name).deleteMany({});
          }
        }
      },
    );

    it('duyệt xong ngay trước lúc gửi báo vắng: không báo nữa', async () => {
      // Buổi đang học: đơn duyệt trước khi hết buổi.
      const sid = await endedSession({
        endTime: new Date(Date.now() + 30 * MIN),
      });
      const requestId = await leaveFor(sid);
      const target = attendance() as any;
      const original = target.notifyStatusChanges.bind(target);
      const spy = jest
        .spyOn(target, 'notifyStatusChanges')
        .mockImplementationOnce(async (...args: any[]) => {
          await approve(requestId);
          return original(...args);
        });
      await mark(sid, 'absent');
      spy.mockRestore();
      expect((await record(sid)).status).toBe('excused');
      expect(await noticesTo('ph')).not.toContain(VANG);
    });

    it('duyệt xen đúng giữa lúc ghi vắng và lúc báo: vẫn là có phép, không báo', async () => {
      const sid = await endedSession();
      const requestId = await leaveFor(sid);
      const model = m('Attendance');
      const original = model.bulkWrite.bind(model);
      const spy = jest
        .spyOn(model, 'bulkWrite')
        .mockImplementationOnce(async (...args: any[]) => {
          const result = await (original as any)(...args);
          await approve(requestId);
          return result;
        });
      expect((await mark(sid, 'absent')).body.status).toBe('excused');
      spy.mockRestore();
      expect((await record(sid)).leaveReason).toBe('sick');
      expect(await noticesTo('ph')).not.toContain(VANG);
    });
  });

  describe('thông báo', () => {
    afterEach(() => {
      delete process.env.ATTENDANCE_CLOSE_AFTER_END_MINUTES;
    });
    const MIN = 60_000;
    const notices = (who: string) =>
      m('Notification').find({ userId: id[who] }).lean<any[]>();
    const clear = () => m('Notification').deleteMany({});
    /** Buổi Toán hôm nay, bắt đầu và kết thúc cách đây chừng này phút. */
    const todayLeave = async (startAgo: number, endAgo: number) => {
      const start = new Date(Date.now() - startAgo * MIN);
      const sid = await session(start.toISOString(), {
        type: 'makeup',
        endTime: new Date(Date.now() - endAgo * MIN),
      });
      const res = await create([lesson(start.toISOString(), 'toan', sid)]);
      expect(res.status).toBe(201);
      await clear();
      return { sid, requestId: res.body.requests[0]._id as string };
    };
    const reject = async (requestId: string) => {
      const res = await send('gv', 'post', `/${requestId}/reject`, {
        reason: 'Thiếu giấy khám',
      });
      expect(res.status).toBe(200);
      const [notice] = await notices('ph');
      return notice.body as string;
    };

    it('đơn mới: báo GV của lớp và admin, không báo người khác', async () => {
      const res = await create([
        lesson(at(1, '18:00')),
        lesson(at(4, '18:00')),
        lesson(at(2, '08:00'), 'anh'),
      ]);
      expect(res.status).toBe(201);
      const toan = res.body.requests.find((r: any) => r.class._id === id.toan);
      const gv = await notices('gv');
      expect(gv).toHaveLength(1);
      expect(gv[0]).toMatchObject({
        title: 'Đơn xin nghỉ mới',
        link: `/(tabs)/schedule?leaveRequestId=${toan._id}`,
      });
      expect(gv[0].body).toMatch(
        /^Phụ huynh ph xin cho hs \(lớp toan\) nghỉ buổi 18:00 ngày .+ và 1 buổi khác\.$/,
      );
      expect(await notices('gvkhac')).toHaveLength(1);
      const admin = await notices('admin');
      expect(admin.map((n) => n.link).sort()).toEqual(
        res.body.requests
          .map((r: any) => `/(tabs)/admin/requests?leaveRequestId=${r._id}`)
          .sort(),
      );
      for (const who of ['ph', 'me', 'hs', 'thay']) {
        expect(await notices(who)).toEqual([]);
      }
    });

    it('duyệt: báo mọi phụ huynh của em, mở đúng đơn', async () => {
      const requestId = await pending();
      await clear();
      await send('admin', 'post', `/${requestId}/approve`);
      for (const who of ['ph', 'me']) {
        const list = await notices(who);
        expect(list).toHaveLength(1);
        expect(list[0]).toMatchObject({
          title: 'Đơn xin nghỉ đã được duyệt',
          link: `/(tabs)/schedule?leaveRequestId=${requestId}`,
        });
        expect(String(list[0].studentId)).toBe(id.hs);
      }
      expect(await notices('phkhac')).toEqual([]);
      expect(await notices('hs')).toEqual([]);
    });

    it('từ chối khi buổi chưa học: có lý do, không nói vắng', async () => {
      const requestId = await pending();
      await clear();
      const body = await reject(requestId);
      expect(body).toContain('Lý do: Thiếu giấy khám');
      expect(body).not.toContain('tính là vắng');
    });

    it.each([
      ['buổi đã xong, còn trong khoảng chờ', 100, 10, null, false],
      ['hết khoảng chờ mà chưa điểm danh', 100, 10, null, true, '5'],
      ['buổi đã xong, đã ghi vắng', 100, 10, 'absent', true],
      ['buổi đã xong nhưng em có mặt', 100, 10, 'present', false],
      ['đang học, GV đã ghi vắng', 30, -60, 'absent', true],
      ['đang học, chưa điểm danh', 30, -60, null, false],
    ] as Array<
      [string, number, number, string | null, boolean, string?]
    >)(
      'từ chối khi %s: câu "tính là vắng" đúng thực tế',
      async (_, startAgo, endAgo, status, absent, grace = '120') => {
        process.env.ATTENDANCE_CLOSE_AFTER_END_MINUTES = grace;
        const { sid, requestId } = await todayLeave(startAgo, endAgo);
        if (status) {
          await m('Attendance').create({
            sessionId: sid,
            studentId: id.hs,
            status,
            source: 'manual',
          });
        }
        const body = await reject(requestId);
        expect(/Buổi .+ được tính là vắng\./.test(body)).toBe(absent);
      },
    );

    it('màn hình khoá không hiện tên học sinh, lý do', async () => {
      const requestId = await pending();
      await reject(requestId);
      const notice = (await notices('ph'))[0];
      expect(notice.body).toContain('hs');
      expect(pushTextFor(notice)).toEqual({
        title: 'Đơn xin nghỉ không được duyệt',
        body: 'Có cập nhật về đơn xin nghỉ. Mở ứng dụng để xem chi tiết.',
      });
    });

    it('gửi thông báo lỗi: đơn vẫn được tạo và xử lý', async () => {
      const spy = jest
        .spyOn(m('Notification'), 'bulkWrite')
        .mockRejectedValue(new Error('mất kết nối'));
      const requestId = await pending();
      const res = await send('gv', 'post', `/${requestId}/approve`);
      spy.mockRestore();
      expect([res.status, res.body.status]).toEqual([200, 'approved']);
    });
  });

  describe('hàng "Yêu cầu cần xử lý" của admin', () => {
    const queue = async (query: string) => {
      const res = await request(app.getHttpServer())
        .get(`/admin/approvals${query}`)
        .set('Authorization', `Bearer ${token.admin}`);
      expect(res.status).toBe(200);
      return res.body;
    };
    const ALL = 'contact,password_reset,register,leave_request';
    /** Liên hệ, đơn Toán, liên hệ, đơn Anh: cũ đến mới. */
    const seed = async () => {
      const contact = async (name: string, minute: number) =>
        String(
          (
            await m('ApprovalRequest').create({
              type: 'contact',
              status: 'pending',
              metadata: { name },
              createdAt: new Date(2026, 0, 1, 8, minute),
            })
          )._id,
        );
      const requests = (
        await create([lesson(at(1, '18:00')), lesson(at(2, '08:00'), 'anh')], {
          note: 'Khám răng',
        })
      ).body.requests;
      const leaveOf = async (cls: string, minute: number) => {
        const found = requests.find((r: any) => r.class._id === id[cls])._id;
        await m('LeaveRequest').collection.updateOne(
          { _id: (await m('LeaveRequest').findById(found))._id },
          { $set: { createdAt: new Date(2026, 0, 1, 8, minute) } },
        );
        return found as string;
      };
      return [
        await contact('Lan', 1),
        await leaveOf('toan', 2),
        await contact('Hoa', 3),
        await leaveOf('anh', 4),
      ];
    };
    const idsOf = (body: any) => body.items.map((i: any) => i._id);

    it('client cũ không thấy gì khác, chỉ thêm số đơn chờ', async () => {
      const [lan, , hoa] = await seed();
      for (const query of ['', '?type=contact,password_reset,register']) {
        const body = await queue(query);
        expect(idsOf(body)).toEqual([hoa, lan]);
        expect(body.total).toBe(2);
        expect(body.items[0]).not.toHaveProperty('leave');
        expect(body.pendingCounts).toEqual({
          contact: 2,
          password_reset: 0,
          register: 0,
          total: 2,
          leave_request: 2,
        });
      }
    });

    it('trộn đúng thứ tự, chia trang không lặp, không sót', async () => {
      const [lan, toan, hoa, anh] = await seed();
      const all = await queue(`?type=${ALL}`);
      expect(idsOf(all)).toEqual([anh, hoa, toan, lan]);
      expect(all.total).toBe(4);
      const pages = await Promise.all(
        [1, 2, 3].map((p) => queue(`?type=${ALL}&limit=2&page=${p}`)),
      );
      expect(pages.map(idsOf)).toEqual([[anh, hoa], [toan, lan], []]);
      expect(idsOf(await queue('?type=leave_request&limit=1&page=2'))).toEqual([
        toan,
      ]);
    });

    it('một dòng đơn xin nghỉ: đủ trường, duyệt được', async () => {
      const [, toan] = await seed();
      const body = await queue(`?type=leave_request&classId=${id.toan}`);
      expect(body.items).toEqual([
        expect.objectContaining({
          _id: toan,
          type: 'leave_request',
          status: 'pending',
          userId: id.hs,
          name: 'hs',
          phone: '0900000001',
          branchId: id.cs1,
          branchName: 'cs1',
          message: 'Khám răng',
          resolvedAt: null,
        }),
      ]);
      expect(body.items[0].leave).toMatchObject({
        _id: toan,
        canReview: true,
        class: { name: 'toan' },
      });
    });

    it('lọc cơ sở, lớp, tìm kiếm, trạng thái', async () => {
      const [, toan, hoa, anh] = await seed();
      const ids = async (query: string) =>
        idsOf(await queue(`?type=${ALL}&${query}`));
      expect(await ids(`branchId=${id.cs1}`)).toEqual([toan]);
      expect(await ids(`branchId=${id.cs2}`)).toEqual([anh]);
      expect(await ids(`classId=${id.anh}`)).toEqual([anh]);
      expect(await ids('q=hoa')).toEqual([hoa]);
      expect(await ids('q=0900000001')).toEqual([anh, toan]);
      expect(await ids('q=toan')).toEqual([toan]);
      await send('admin', 'post', `/${toan}/reject`, { reason: 'Trùng' });
      expect(await ids('q=hs')).toEqual([anh]);
      const [closed] = (await queue(`?type=${ALL}&status=closed`)).items;
      expect(closed).toMatchObject({
        _id: toan,
        status: 'rejected',
        note: 'Trùng',
        resolvedByName: 'admin',
      });
      expect(await ids('status=resolved')).toEqual([]);
      expect(await ids('status=all')).toHaveLength(4);
      expect((await queue('')).pendingCounts.leave_request).toBe(1);
      const bad = await request(app.getHttpServer())
        .get('/admin/approvals?branchId=x')
        .set('Authorization', `Bearer ${token.admin}`);
      expect(bad.status).toBe(400);
    });
  });
});
