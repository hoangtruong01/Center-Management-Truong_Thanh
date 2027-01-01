/**
 * DAT-03: lưu trữ thay cho xoá (người dùng, lớp, buổi học).
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import * as ExcelJS from 'exceljs';
import { AppModule } from '../src/app.module';
import { AttendanceService } from '../src/attendance/attendance.service';
import { vnMonthKey } from '../src/utils/vn-time';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

describe('DAT-03: lưu trữ (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  let passwordHash: string;
  let adminToken: string;
  let adminId: string;

  const http = () => request(app.getHttpServer());
  const call = (
    method: 'get' | 'post' | 'patch' | 'delete',
    url: string,
    body?: object,
    token = adminToken,
  ) => http()[method](url).set('Authorization', `Bearer ${token}`).send(body);
  const login = async (key: string) =>
    http()
      .post('/auth/login')
      .send({ email: `${key}@ar.test`, password: 'Test123!' });
  const user = async (key: string, role: string, extra: object = {}) =>
    String(
      (
        await m('User').create({
          name: `Tên ${key}`,
          email: `${key}@ar.test`,
          passwordHash,
          role,
          status: 'active',
          ...extra,
        })
      )._id,
    );
  const cls = async (extra: object = {}) =>
    String(
      (
        await m('ClassEntity').create({
          name: 'Toán 9',
          status: 'active',
          fee: 500000,
          ...extra,
        })
      )._id,
    );
  const session = async (
    classId: string,
    startMs: number,
    extra: object = {},
  ) =>
    String(
      (
        await m('Session').create({
          classId,
          startTime: new Date(startMs),
          endTime: new Date(startMs + HOUR),
          status: 'approved',
          ...extra,
        })
      )._id,
    );
  const attend = (sessionId: string, studentId: string) =>
    m('Attendance').create({ sessionId, studentId, status: 'present' });
  const raw = async (model: string, id: string): Promise<any> =>
    m(model).findById(id).lean();
  const ids = (res: request.Response) => res.body.map((x: any) => x._id).sort();

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    await m('Session').init();
    passwordHash = await bcrypt.hash('Test123!', 4);
    adminId = await user('admin', 'admin');
    adminToken = (await login('admin')).body.accessToken;
  });
  beforeEach(async () => {
    await m('User').deleteMany({ _id: { $ne: adminId } });
    await Promise.all(
      [
        'ClassEntity',
        'Session',
        'Attendance',
        'StudentPaymentRequest',
        'ClassPaymentRequest',
        'Message',
      ].map((n) => m(n).deleteMany({})),
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('người dùng', () => {
    it('chưa có dữ liệu: xoá hẳn, gỡ khỏi danh sách con của PH', async () => {
      const hs = await user('hs', 'student');
      const ph = await user('ph', 'parent', { childrenIds: [hs] });
      expect((await call('get', `/users/${hs}/delete-check`)).body).toEqual({
        mode: 'delete',
        warnings: [],
        activeClasses: [],
        blockedBy: null,
      });
      const res = await call('delete', `/users/${hs}`);
      expect([res.status, res.body]).toEqual([200, { deleted: true }]);
      expect(await raw('User', hs)).toBeNull();
      expect((await raw('User', ph)).childrenIds).toEqual([]);
    });

    it('đã vào lớp: lưu trữ, khoá, token cũ bị từ chối, ẩn khỏi danh sách; khôi phục được', async () => {
      const hs = await user('hs', 'student');
      const lop = await cls({ studentIds: [hs] });
      const token = (await login('hs')).body.accessToken;
      expect((await call('get', `/users/${hs}/delete-check`)).body.mode).toBe(
        'archive',
      );
      const res = await call('delete', `/users/${hs}`);
      expect([res.status, res.body]).toEqual([
        200,
        { archived: true, warnings: [] },
      ]);
      expect(await raw('User', hs)).toMatchObject({
        status: 'locked',
        archivedAt: expect.any(Date),
        archivedBy: new Types.ObjectId(adminId),
      });
      expect((await login('hs')).status).toBe(401);
      expect((await call('get', `/users/${hs}`, undefined, token)).status).toBe(
        401,
      );
      expect(
        ((await raw('ClassEntity', lop)).studentIds as unknown[]).map(String),
      ).toEqual([hs]);

      expect(ids(await call('get', '/users?role=student'))).toEqual([]);
      expect(
        ids(await call('get', '/users?role=student&includeArchived=true')),
      ).toEqual([hs]);
      expect(ids(await call('get', '/users?archivedOnly=true'))).toEqual([hs]);

      expect((await call('post', `/users/${hs}/restore`)).body).toEqual({
        restored: true,
      });
      const back = await raw('User', hs);
      expect(back.status).toBe('active');
      for (const f of [
        'archivedAt',
        'archivedBy',
        'archiveReason',
        'statusBeforeArchive',
      ]) {
        expect(back).not.toHaveProperty(f);
      }
      expect((await login('hs')).status).toBe(201);
      expect(ids(await call('get', '/users?role=student'))).toEqual([hs]);
    });

    it('khôi phục về đúng trạng thái trước đó; lý do bắt đầu bằng $ được lưu nguyên văn', async () => {
      const hs = await user('hs', 'student', { status: 'pending' });
      await call('post', `/users/${hs}/archive`, {
        reason: ' $status ',
      }).expect(200);
      expect((await raw('User', hs)).archiveReason).toBe('$status');
      await call('post', `/users/${hs}/restore`).expect(200);
      expect((await raw('User', hs)).status).toBe('pending');
    });

    it('GV đang dạy lớp hoạt động: 409 kèm danh sách lớp; đổi GV xong thì lưu trữ được', async () => {
      const gv = await user('gv', 'teacher');
      const gv2 = await user('gv2', 'teacher');
      const lop = await cls({ teacherId: gv });
      const classes = [{ _id: lop, name: 'Toán 9' }];
      expect(
        (await call('get', `/users/${gv}/delete-check`)).body.activeClasses,
      ).toEqual(classes);
      for (const res of [
        await call('delete', `/users/${gv}`),
        await call('post', `/users/${gv}/archive`),
      ]) {
        expect(res.status).toBe(409);
        expect(res.body).toMatchObject({
          code: 'TEACHER_HAS_ACTIVE_CLASSES',
          classes,
        });
      }
      await call('patch', `/classes/${lop}`, { teacherId: gv2 }).expect(200);
      await call('post', `/users/${gv}/archive`).expect(200);
    });

    it('HS còn nợ: cho lưu trữ, kèm cảnh báo', async () => {
      const hs = await user('hs', 'student');
      const lop = await cls({ studentIds: [hs] });
      await call('post', '/payment-requests/class', {
        classId: lop,
        title: 'HP',
        dueDate: new Date(Date.now() + DAY).toISOString(),
      }).expect(201);
      const res = await call('delete', `/users/${hs}`);
      expect(res.body).toEqual({
        archived: true,
        warnings: ['HAS_UNPAID_REQUESTS'],
      });
    });

    it('không tự lưu trữ mình; lưu trữ/khôi phục lần 2 => 409; sửa khi đang lưu trữ => 409', async () => {
      const self = await call('delete', `/users/${adminId}`);
      expect([self.status, self.body.code].join()).toMatch(
        /^400,CANNOT_ARCHIVE_SELF$/,
      );
      const hs = await user('hs', 'student');
      const code = async (r: request.Test) => {
        const res = await r;
        return [res.status, res.body.code];
      };
      expect(await code(call('post', `/users/${hs}/restore`))).toEqual([
        409,
        'NOT_ARCHIVED',
      ]);
      await call('post', `/users/${hs}/archive`).expect(200);
      expect(await code(call('post', `/users/${hs}/archive`))).toEqual([
        409,
        'ALREADY_ARCHIVED',
      ]);
      expect(
        await code(call('patch', `/users/${hs}`, { status: 'active' })),
      ).toEqual([409, 'RECORD_ARCHIVED']);
      expect(await code(call('post', `/users/${hs}/reset-password`))).toEqual([
        409,
        'RECORD_ARCHIVED',
      ]);
      const lop = await cls();
      expect(
        await code(call('post', `/classes/${lop}/students`, { studentId: hs })),
      ).toEqual([409, 'RECORD_ARCHIVED']);
    });

    it('ẩn khỏi danh bạ chat và không bị đánh vắng tự động sau khi lưu trữ', async () => {
      const gv = await user('gv', 'teacher');
      const [a, b] = [await user('a', 'student'), await user('b', 'student')];
      const lop = await cls({ teacherId: gv, studentIds: [a, b] });
      await m('ClassEntity').updateOne(
        { _id: lop },
        {
          enrollments: [a, b].map((s) => ({
            studentId: s,
            enrolledAt: new Date(Date.now() - 9 * DAY),
            enrolledAtSource: 'exact',
          })),
        },
      );
      const gvToken = (await login('gv')).body.accessToken;
      const old = await session(lop, Date.now() - 5 * DAY);
      const recent = await session(lop, Date.now() - 210 * 60_000);
      await m('User').updateOne(
        { _id: a },
        { archivedAt: new Date(Date.now() - DAY), status: 'locked' },
      );

      const contacts = await call(
        'get',
        '/chat/available-users',
        undefined,
        gvToken,
      );
      expect(ids(contacts)).toEqual([b]);
      await app.get(AttendanceService).runAttendanceScan();
      const absent = await m('Attendance').find({ sessionId: recent }).lean();
      expect(absent.map((r: any) => String(r.studentId))).toEqual([b]);
      // Buổi trước khi lưu trữ vẫn tính như cũ.
      await app.get(AttendanceService).backfillAutoAbsent(new Date());
      expect(await m('Attendance').countDocuments({ sessionId: old })).toBe(2);
    });

    it('khôi phục học sinh: các buổi trong lúc lưu trữ vẫn không tính vắng', async () => {
      const gv = await user('gv', 'teacher');
      const a = await user('a', 'student');
      const lop = await cls({ teacherId: gv, studentIds: [a] });
      await m('ClassEntity').updateOne(
        { _id: lop },
        {
          enrollments: [
            {
              studentId: a,
              enrolledAt: new Date(Date.now() - 30 * DAY),
              enrolledAtSource: 'exact',
            },
          ],
        },
      );
      const before = await session(lop, Date.now() - 9 * DAY);
      const during = [
        await session(lop, Date.now() - 5 * DAY),
        await session(lop, Date.now() - 4 * DAY),
        await session(lop, Date.now() - 3 * DAY),
      ];
      await call('post', `/users/${a}/archive`, {}).expect(200);
      await m('User').updateOne(
        { _id: a },
        { archivedAt: new Date(Date.now() - 7 * DAY) },
      );
      await call('post', `/users/${a}/restore`).expect(200);
      const { archivedPeriods } = await m('User')
        .findById(a)
        .select('+archivedPeriods')
        .lean<any>();
      expect(archivedPeriods).toEqual([
        { from: expect.any(Date), to: expect.any(Date) },
      ]);
      expect((await call('get', `/users/${a}`)).body).not.toHaveProperty(
        'archivedPeriods',
      );

      const stats = async () =>
        (
          await call(
            'get',
            `/attendance/class-summary?classId=${lop}&perStudent=1`,
          )
        ).body.items[0].studentStats[0];
      expect(await stats()).toMatchObject({ total: 1, absent: 1 });
      expect((await call('get', '/attendance/alerts')).body.items).toEqual([]);
      await app.get(AttendanceService).backfillAutoAbsent(new Date());
      expect(
        (await m('Attendance').find({ studentId: a }).lean<any[]>()).map((r) =>
          String(r.sessionId),
        ),
      ).toEqual([before]);
      // Thầy cô có điểm danh thật cho buổi trong lúc đó thì vẫn tính.
      await m('Attendance').create({
        sessionId: during[0],
        studentId: a,
        status: 'present',
      });
      expect(await stats()).toMatchObject({ total: 2, present: 1, absent: 1 });
    });
  });

  describe('lớp', () => {
    it('lớp trống: xoá hẳn cùng các buổi', async () => {
      const lop = await cls();
      await session(lop, Date.now() + DAY);
      expect((await call('delete', `/classes/${lop}`)).body).toEqual({
        deleted: true,
      });
      expect(await m('Session').countDocuments()).toBe(0);
    });

    it('lớp còn học sinh hoặc dòng ghi danh: chỉ lưu trữ, giữ danh sách và ngày vào lớp', async () => {
      const hs = await user('hs', 'student');
      const enrollments = [
        {
          studentId: hs,
          enrolledAt: new Date(Date.now() - 9 * DAY),
          enrolledAtSource: 'exact',
        },
      ];
      for (const extra of [{ studentIds: [hs] }, { enrollments }]) {
        const lop = await cls(extra);
        // Đặt thẳng vào DB: hook của schema có thể tự đồng bộ hai trường.
        await m('ClassEntity').collection.updateOne(
          { _id: new Types.ObjectId(lop) },
          { $set: { studentIds: [], enrollments: [], ...extra } },
        );
        const before = await raw('ClassEntity', lop);
        expect(
          (await call('get', `/classes/${lop}/delete-check`)).body.mode,
        ).toBe('archive');
        expect((await call('delete', `/classes/${lop}`)).body).toEqual({
          archived: true,
          warnings: [],
        });
        const after = await raw('ClassEntity', lop);
        expect(after.archivedAt).toBeInstanceOf(Date);
        expect(after.studentIds).toEqual(before.studentIds);
        expect(after.enrollments).toEqual(before.enrollments);
      }
    });

    it('học sinh được thêm đúng lúc đang xoá: lớp được lưu trữ, không mất', async () => {
      const hs = await user('hs', 'student');
      const lop = await cls();
      const s = await session(lop, Date.now() + DAY);
      const model = m('ClassEntity');
      const original = model.deleteOne.bind(model);
      jest.spyOn(model, 'deleteOne').mockImplementationOnce(((f: object) => ({
        exec: async () => {
          await model.collection.updateOne(
            { _id: new Types.ObjectId(lop) },
            { $set: { studentIds: [new Types.ObjectId(hs)] } },
          );
          return original(f).exec();
        },
      })) as never);
      expect((await call('delete', `/classes/${lop}`)).body.archived).toBe(
        true,
      );
      expect(await raw('ClassEntity', lop)).not.toBeNull();
      expect(await raw('Session', s)).not.toBeNull();
    });

    it('đã điểm danh: lưu trữ, huỷ buổi tương lai, giữ buổi cũ và báo cáo Excel', async () => {
      const gv = await user('gv', 'teacher');
      const hs = await user('hs', 'student', { studentCode: 'HS0001' });
      const lop = await cls({ teacherId: gv, studentIds: [hs] });
      const past = await session(lop, Date.now() - DAY);
      const future = await session(lop, Date.now() + DAY);
      await attend(past, hs);
      const res = await call('delete', `/classes/${lop}`);
      expect(res.body).toEqual({ archived: true, warnings: [] });
      expect(await raw('ClassEntity', lop)).toMatchObject({
        status: 'inactive',
      });
      expect(await raw('Session', past)).toMatchObject({ status: 'approved' });
      expect(await raw('Session', future)).toMatchObject({
        status: 'cancelled',
        isActive: false,
        cancelReason: 'Lớp đã lưu trữ',
      });
      expect(ids(await call('get', '/classes'))).toEqual([]);
      expect(ids(await call('get', '/classes?archivedOnly=true'))).toEqual([
        lop,
      ]);
      // GV không thấy lớp, kể cả khi gửi tham số
      const gvToken = (await login('gv')).body.accessToken;
      expect(
        ids(
          await call(
            'get',
            '/classes?includeArchived=true',
            undefined,
            gvToken,
          ),
        ),
      ).toEqual([]);

      const month = vnMonthKey(new Date(Date.now() - DAY));
      const xlsx = await call(
        'get',
        `/reports/attendance.xlsx?classId=${lop}&month=${month}`,
      )
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(xlsx.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(xlsx.body);
      const cells: string[] = [];
      wb.worksheets[0].eachRow((row) =>
        row.eachCell((c) => cells.push(String(c.value))),
      );
      expect(cells).toContain('HS0001');
      expect(cells).toContain('C');

      // Khôi phục: về hoạt động, buổi đã huỷ vẫn huỷ
      await call('post', `/classes/${lop}/restore`).expect(200);
      expect(await raw('ClassEntity', lop)).toMatchObject({ status: 'active' });
      expect(await raw('Session', future)).toMatchObject({
        status: 'cancelled',
      });
      expect(ids(await call('get', '/classes'))).toEqual([lop]);
    });

    it('lớp đã lưu trữ: không sửa, thêm HS, tạo buổi, tạo khoản thu được', async () => {
      const hs = await user('hs', 'student');
      const hs2 = await user('hs2', 'student');
      const lop = await cls({
        studentIds: [hs],
        schedule: [{ dayOfWeek: 2, startTime: '18:00', endTime: '19:00' }],
      });
      const s = await session(lop, Date.now() + DAY);
      await call('post', `/classes/${lop}/archive`).expect(200);
      const at = {
        startTime: new Date(Date.now() + DAY).toISOString(),
        endTime: new Date(Date.now() + DAY + HOUR).toISOString(),
      };
      const blocked = [
        () => call('patch', `/classes/${lop}`, { status: 'active' }),
        () => call('post', `/classes/${lop}/students`, { studentId: hs2 }),
        () =>
          call('post', `/classes/${lop}/students/bulk`, { studentIds: [hs2] }),
        () => call('post', '/sessions', { classId: lop, ...at }),
        () => call('post', '/sessions/bulk', { classId: lop, sessions: [at] }),
        () =>
          call('post', '/sessions/generate', {
            classId: lop,
            startDate: at.startTime,
            endDate: at.endTime,
          }),
        () => call('patch', `/sessions/${s}`, { status: 'approved' }),
        () =>
          call('post', '/payment-requests/class', {
            classId: lop,
            title: 'HP',
          }),
      ];
      for (const r of blocked) {
        const res = await r();
        expect([res.status, res.body.code]).toEqual([409, 'RECORD_ARCHIVED']);
      }
    });

    it.each(['lưu trữ', 'khoá'])(
      'giáo viên đã bị %s: không khôi phục, không bật lại lớp; đổi giáo viên xong thì được',
      async (how) => {
        const gv = await user('gv', 'teacher');
        const gv2 = await user('gv2', 'teacher');
        const hs = await user('hs', 'student');
        const archived = await cls({ teacherId: gv, studentIds: [hs] });
        const stopped = await cls({ teacherId: gv, status: 'inactive' });
        await call('post', `/classes/${archived}/archive`).expect(200);
        if (how === 'lưu trữ')
          await call('post', `/users/${gv}/archive`).expect(200);
        else await m('User').updateOne({ _id: gv }, { status: 'locked' });

        const message = `Tài khoản giáo viên Tên gv đã bị ${how}. Hãy đổi giáo viên cho lớp trước, hoặc mở lại tài khoản này.`;
        for (const res of [
          await call('post', `/classes/${archived}/restore`),
          await call('patch', `/classes/${stopped}`, { status: 'active' }),
          // Form lớp trên web gửi kèm giáo viên cũ.
          await call('patch', `/classes/${stopped}`, {
            status: 'active',
            teacherId: gv,
          }),
        ]) {
          expect(res.status).toBe(409);
          expect(res.body).toMatchObject({
            code: 'CLASS_TEACHER_UNAVAILABLE',
            message,
            teacher: { _id: gv, name: 'Tên gv' },
          });
        }
        expect((await raw('ClassEntity', archived)).archivedAt).toBeTruthy();
        expect((await raw('ClassEntity', stopped)).status).toBe('inactive');

        // Lớp đang lưu trữ chỉ đổi được giáo viên, không kèm trường khác.
        const both = await call('patch', `/classes/${archived}`, {
          teacherId: gv2,
          name: 'Tên mới',
        });
        expect(both.body.code).toBe('RECORD_ARCHIVED');
        await call('patch', `/classes/${archived}`, { teacherId: gv2 }).expect(
          200,
        );
        await call('post', `/classes/${archived}/restore`).expect(200);
        const lop = await raw('ClassEntity', archived);
        expect([lop.status, String(lop.teacherId)]).toEqual(['active', gv2]);
        await call('patch', `/classes/${stopped}`, {
          status: 'active',
          teacherId: gv2,
        }).expect(200);
      },
    );

    it('lớp ngừng hoạt động từ trước hoặc chưa có giáo viên: khôi phục như thường', async () => {
      const gv = await user('gv', 'teacher', { status: 'locked' });
      const hs = await user('hs', 'student');
      for (const extra of [{ teacherId: gv, status: 'inactive' }, {}]) {
        const lop = await cls({ studentIds: [hs], ...extra });
        await call('post', `/classes/${lop}/archive`).expect(200);
        await call('post', `/classes/${lop}/restore`).expect(200);
      }
    });

    it('huỷ buổi tương lai lỗi: lớp trở lại như cũ', async () => {
      const lop = await cls();
      jest.spyOn(m('Session'), 'updateMany').mockImplementationOnce(() => {
        throw new Error('x');
      });
      expect((await call('post', `/classes/${lop}/archive`)).status).toBe(500);
      const c = await raw('ClassEntity', lop);
      expect(c.status).toBe('active');
      expect(c.archivedAt).toBeUndefined();
    });

    it('khoản thu mới không tính HS đã lưu trữ', async () => {
      const [a, b] = [await user('a', 'student'), await user('b', 'student')];
      const lop = await cls({ studentIds: [a, b] });
      await call('post', `/users/${a}/archive`).expect(200);
      await call('post', '/payment-requests/class', {
        classId: lop,
        title: 'HP',
      }).expect(201);
      const rows = await m('StudentPaymentRequest').find().lean();
      expect(rows.map((r: any) => String(r.studentId))).toEqual([b]);
      // Sửa lớp vẫn được dù trong lớp có HS đã lưu trữ
      await call('patch', `/classes/${lop}`, { studentIds: [a, b] }).expect(
        200,
      );
    });
  });

  describe('buổi học', () => {
    it('chưa điểm danh: xoá hẳn', async () => {
      const s = await session(await cls(), Date.now() + DAY);
      expect((await call('get', `/sessions/${s}/delete-check`)).body).toEqual({
        mode: 'delete',
        warnings: [],
        attendanceCount: 0,
        activeClasses: [],
        blockedBy: null,
      });
      expect((await call('delete', `/sessions/${s}`)).body).toEqual({
        deleted: true,
      });
      expect(await raw('Session', s)).toBeNull();
    });

    it('đã điểm danh: cảnh báo kèm số lượt; khôi phục thì điểm danh được tính lại', async () => {
      const [a, b] = [await user('a', 'student'), await user('b', 'student')];
      const lop = await cls({ studentIds: [a, b] });
      const s = await session(lop, Date.now() - DAY);
      await attend(s, a);
      await attend(s, b);
      const total = async () =>
        (await call('get', `/attendance/statistics?studentId=${a}`)).body.total;
      expect(await total()).toBe(1);

      expect((await call('get', `/sessions/${s}/delete-check`)).body).toEqual({
        mode: 'archive',
        warnings: ['HAS_ATTENDANCE'],
        attendanceCount: 2,
        activeClasses: [],
        blockedBy: null,
      });
      expect((await call('delete', `/sessions/${s}`)).body).toEqual({
        archived: true,
        warnings: ['HAS_ATTENDANCE'],
        attendanceCount: 2,
      });
      expect(await raw('Session', s)).toMatchObject({
        status: 'cancelled',
        isActive: false,
        cancelReason: 'Buổi học đã lưu trữ',
      });
      expect(await m('Attendance').countDocuments()).toBe(2);
      expect(await total()).toBe(0);
      const range = `startDate=${new Date(Date.now() - 2 * DAY).toISOString()}&endDate=${new Date().toISOString()}`;
      expect(ids(await call('get', `/sessions?classId=${lop}`))).toEqual([]);
      expect(ids(await call('get', `/sessions/schedule?${range}`))).toEqual([]);
      expect(
        ids(await call('get', `/sessions/schedule?${range}&archivedOnly=true`)),
      ).toEqual([s]);
      expect(
        (await call('patch', `/sessions/${s}`, { note: 'x' })).body.code,
      ).toBe('RECORD_ARCHIVED');

      await call('post', `/sessions/${s}/restore`).expect(200);
      const back = await raw('Session', s);
      expect(back).toMatchObject({ status: 'approved', isActive: true });
      expect(back.cancelReason).toBeUndefined();
      expect(await total()).toBe(1);
    });

    it('khôi phục khi khung giờ đã có buổi khác, hoặc lớp đang lưu trữ => 409', async () => {
      const lop = await cls();
      const start = Date.now() + DAY;
      const s = await session(lop, start);
      await call('post', `/sessions/${s}/archive`).expect(200);
      const other = await session(lop, start + HOUR / 2, { type: 'makeup' });
      const taken = await call('post', `/sessions/${s}/restore`);
      expect([taken.status, taken.body.code]).toEqual([
        409,
        'SESSION_SLOT_TAKEN',
      ]);
      await call('delete', `/sessions/${other}`).expect(200);
      await call('post', `/classes/${lop}/archive`).expect(200);
      const res = await call('post', `/sessions/${s}/restore`);
      expect([res.status, res.body.code]).toEqual([409, 'RECORD_ARCHIVED']);
      expect(await raw('Session', s)).toMatchObject({ status: 'cancelled' });
    });

    it('buổi đã huỷ từ trước: giữ lý do huỷ cũ, khôi phục vẫn là đã huỷ', async () => {
      const s = await session(await cls(), Date.now() - DAY, {
        status: 'cancelled',
        cancelReason: 'GV ốm',
      });
      await call('post', `/sessions/${s}/archive`).expect(200);
      await call('post', `/sessions/${s}/restore`).expect(200);
      expect(await raw('Session', s)).toMatchObject({
        status: 'cancelled',
        cancelReason: 'GV ốm',
      });
    });
  });

  it('lý do và người lưu trữ chỉ admin thấy', async () => {
    const [gv, hs] = [await user('gv', 'teacher'), await user('hs', 'student')];
    const lop = await cls({ teacherId: gv, studentIds: [hs] });
    const s = await session(lop, Date.now() + DAY);
    const reason = { reason: 'Ghi chú nội bộ' };
    await call('post', `/sessions/${s}/archive`, reason).expect(200);
    await call('post', `/classes/${lop}/archive`, reason).expect(200);
    for (const url of [`/sessions/${s}`, `/classes/${lop}`]) {
      expect((await call('get', url)).body.archiveReason).toBe(reason.reason);
      for (const who of ['gv', 'hs']) {
        const { accessToken } = (await login(who)).body;
        const res = await request(app.getHttpServer())
          .get(url)
          .set('Authorization', `Bearer ${accessToken}`);
        expect(res.status).toBe(200);
        expect(res.body).not.toHaveProperty('archiveReason');
        expect(res.body).not.toHaveProperty('archivedBy');
      }
    }
  });

  it('id sai hoặc không có => 404; không phải admin => 403', async () => {
    await user('gv', 'teacher');
    const gvToken = (await login('gv')).body.accessToken;
    for (const kind of ['users', 'classes', 'sessions']) {
      for (const id of ['sai', String(new Types.ObjectId())]) {
        expect((await call('delete', `/${kind}/${id}`)).status).toBe(404);
        expect((await call('post', `/${kind}/${id}/restore`)).status).toBe(404);
      }
      expect(
        (await call('post', `/${kind}/${adminId}/archive`, {}, gvToken)).status,
      ).toBe(403);
      expect(
        (await call('delete', `/${kind}/${adminId}`, undefined, gvToken))
          .status,
      ).toBe(403);
    }
  });
});
