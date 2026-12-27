/**
 * CLS-03: kiểm trùng lịch học sinh giống nhau ở mọi đường thêm HS vào lớp.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import * as ExcelJS from 'exceljs';
import { AppModule } from '../src/app.module';
import { AppValidationPipe } from '../src/common/validation';
import { vnDateKey } from '../src/utils/vn-time';

const DAY = 24 * 3600_000;
const slot = (dayOfWeek: number, startTime: string, endTime: string) => ({
  dayOfWeek,
  startTime,
  endTime,
});
const day = (n: number) =>
  new Date(`${vnDateKey(Date.now() + n * DAY)}T00:00:00.000Z`);

describe('CLS-03: trùng lịch học sinh (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let token: string;
  let n = 0;
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const http = () => request(app.getHttpServer());
  const call = (method: 'get' | 'post' | 'patch', url: string, body?: object) =>
    http()[method](url).set('Authorization', `Bearer ${token}`).send(body);
  const user = async (name: string, role = 'student') =>
    String(
      (
        await m('User').create({
          name,
          email: `u${++n}@c3.test`,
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
          name: 'Toán',
          schedule: [slot(2, '18:00', '19:30')],
          ...extra,
        })
      )._id,
    );
  const members = async (id: string) =>
    (
      (await m('ClassEntity').findById(id).lean<any>()).studentIds as unknown[]
    ).map(String);
  const conflictsOf = async (target: string, hs: string, q = '') =>
    (await call('get', `/classes/${target}/students/${hs}/conflicts${q}`)).body
      .hasConflict;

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
    await user('Admin', 'admin');
    token = (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'u1@c3.test', password: 'Test123!' })
    ).body.accessToken;
  });
  beforeEach(() => m('ClassEntity').deleteMany({}));
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('thêm hàng loạt: HS trùng lịch bị từ chối kèm chi tiết, HS khác vẫn vào lớp', async () => {
    const [an, binh, chi] = [
      await user('An'),
      await user('Bình'),
      await user('Chi'),
    ];
    const other = await cls({
      name: 'Lý',
      subject: 'Vật lý',
      schedule: [slot(2, '19:00', '20:00')],
      studentIds: [an],
    });
    const target = await cls({ studentIds: [chi] });
    const res = await call('post', `/classes/${target}/students/bulk`, {
      studentIds: [an, binh, chi, binh],
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      added: [binh],
      alreadyInClass: [chi],
      rejected: [
        {
          studentId: an,
          studentName: 'An',
          code: 'STUDENT_SCHEDULE_CONFLICT',
          message:
            'Học sinh bị trùng lịch, vui lòng kiểm tra lại: Lý - Vật lý (Thứ 3 19:00-20:00)',
          conflicts: [
            {
              classId: other,
              className: 'Lý',
              subject: 'Vật lý',
              dayOfWeek: 2,
              startTime: '19:00',
              endTime: '20:00',
            },
          ],
        },
      ],
    });
    expect(res.body.class._id).toBe(target);
    expect(await members(target)).toEqual([chi, binh]);
    const { enrollments } = (await m('ClassEntity').collection.findOne({
      _id: new Types.ObjectId(target),
    })) as any;
    expect(enrollments.map((e: any) => String(e.studentId))).toEqual([binh]);
  });

  it('thêm một HS, tạo lớp, sửa danh sách HS của lớp: trùng lịch => 400, không ghi gì', async () => {
    const an = await user('An');
    await cls({ name: 'Lý', studentIds: [an] });
    const target = await cls();
    const free = await cls({
      schedule: [slot(5, '18:00', '19:00')],
      studentIds: [an],
    });
    const count = await m('ClassEntity').countDocuments();
    for (const r of [
      () => call('post', `/classes/${target}/students`, { studentId: an }),
      () => call('patch', `/classes/${target}`, { studentIds: [an] }),
      () =>
        call('post', '/classes', {
          name: 'Mới',
          studentIds: [an],
          schedule: [slot(2, '17:00', '18:30')],
        }),
    ]) {
      const res = await r();
      expect([res.status, res.body.code]).toEqual([
        400,
        'STUDENT_SCHEDULE_CONFLICT',
      ]);
      expect(res.body.message).toContain(
        'Học sinh bị trùng lịch, vui lòng kiểm tra lại: Lý',
      );
      expect(res.body.rejected[0].studentId).toBe(an);
    }
    expect(await m('ClassEntity').countDocuments()).toBe(count);
    expect(await members(target)).toEqual([]);
    // HS đang ở sẵn trong lớp không bị kiểm lại khi lưu lớp.
    await call('patch', `/classes/${free}`, {
      studentIds: [an],
      name: 'Hoá',
    }).expect(200);
    // Giờ sát nhau không tính là trùng.
    await call('post', '/classes', {
      name: 'Sát giờ',
      studentIds: [an],
      schedule: [slot(2, '19:30', '21:00')],
    }).expect(201);
  });

  it('chỉ tính lớp đang hoạt động, chưa lưu trữ, có khoảng ngày giao nhau', async () => {
    const an = await user('An');
    const target = await cls({ startDate: day(10), endDate: day(40) });
    const cases: Array<[object, boolean]> = [
      [{}, true],
      [{ status: 'completed' }, false],
      [{ status: 'inactive' }, false],
      [{ archivedAt: new Date() }, false],
      [{ endDate: day(9) }, false],
      [{ endDate: day(10) }, true],
      [{ startDate: day(41) }, false],
      [{ startDate: day(40) }, true],
      [{ startDate: day(-90), endDate: day(90) }, true],
    ];
    for (const [extra, expected] of cases) {
      const other = await cls({ name: 'Khác', studentIds: [an], ...extra });
      expect([extra, await conflictsOf(target, an)]).toEqual([extra, expected]);
      expect(await conflictsOf(target, an, `?excludeClassId=${other}`)).toBe(
        false,
      );
      await m('ClassEntity').deleteOne({ _id: other });
    }
    // Lớp vừa hết hạn hôm qua nhưng chưa được chuyển sang "completed".
    const open = await cls();
    await cls({ name: 'Hết hạn', studentIds: [an], endDate: day(-1) });
    expect(await conflictsOf(open, an)).toBe(false);
  });

  it('dữ liệu cũ lưu studentIds dạng chuỗi vẫn được kiểm; id sai => 404', async () => {
    const an = await user('An');
    const other = await cls({ name: 'Cũ' });
    await m('ClassEntity').collection.updateOne(
      { _id: new Types.ObjectId(other) },
      { $set: { studentIds: [an] as never } },
    );
    const target = await cls();
    expect(await conflictsOf(target, an)).toBe(true);
    expect(
      (await call('get', `/classes/${target}/students/sai/conflicts`)).status,
    ).toBe(404);
    expect(
      (await call('get', `/classes/sai/students/${an}/conflicts`)).status,
    ).toBe(404);
  });

  it('import HS vào lớp: trả số HS đã vào lớp; lớp đang lưu trữ thì báo lý do', async () => {
    const branch = String(
      (await m('Branch').create({ name: 'CS1', address: 'x' }))._id,
    );
    const run = async (classId: string, email: string) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('HS');
      ws.addRow(['Họ tên', 'Email']);
      ws.addRow(['Em A', email]);
      const file = Buffer.from(await wb.xlsx.writeBuffer());
      return request(app.getHttpServer())
        .post('/imports/users')
        .set('Authorization', `Bearer ${token}`)
        .field({ role: 'student', branchId: branch, classId })
        .attach('file', file, {
          filename: 'hs.xlsx',
          contentType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
    };
    const ok = await cls();
    const good = await run(ok, 'imp1@c3.test');
    expect(good.body).toMatchObject({ successful: 1, enrolled: 1 });
    expect(good.body).not.toHaveProperty('classError');
    expect(await members(ok)).toHaveLength(1);
    const closed = await cls({ archivedAt: new Date() });
    const bad = await run(closed, 'imp2@c3.test');
    expect(bad.body).toMatchObject({ successful: 1, enrolled: 0 });
    expect(bad.body.classError).toContain('đang được lưu trữ');
  });
});
