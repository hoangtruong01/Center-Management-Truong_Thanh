/**
 * PLT-07: mỗi cron ghi lần chạy gần nhất vào `job_runs`; admin đọc ở GET /admin/job-runs.
 */
import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { AttendanceService } from '../src/attendance/attendance.service';
import { ClassesService } from '../src/classes/classes.service';
import { JobId, JobRun } from '../src/job-runs/job-runs';
import { JobRunsController } from '../src/job-runs/job-runs.controller';
import { acquireJobLock, releaseJobLock } from '../src/utils/job-lock';

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
type Row = Omit<JobRun, `last${string}`> & Record<string, string | null>;

describe('GET /admin/job-runs (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const token: Record<string, string> = {};
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const runs = () =>
    app
      .get<Connection>(getConnectionToken())
      .collection<{ _id: string; watchedSince: Date }>('job_runs');
  const get = (who?: string) => {
    const req = request(app.getHttpServer()).get('/admin/job-runs');
    return who ? req.set('Authorization', `Bearer ${token[who]}`) : req;
  };
  const row = async (job: JobId) =>
    ((await get('admin').expect(200)).body.items as Row[]).find(
      (r) => r.job === job,
    )!;
  const restart = () => app.get(JobRunsController).onApplicationBootstrap();
  const scan = () => app.get(AttendanceService).handleScheduledAttendanceScan();
  const closeClasses = () => app.get(ClassesService).handleExpiredClasses();
  const set = (job: JobId, fields: object) =>
    runs().updateOne({ _id: job }, { $set: fields }, { upsert: true });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication();
    await app.init();
    const passwordHash = await bcrypt.hash('Test123!', 4);
    for (const role of ['admin', 'teacher', 'student', 'parent']) {
      const email = `${role}@job.test`;
      await m('User').create({
        name: role,
        email,
        role,
        status: 'active',
        passwordHash,
      });
      token[role] = (
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email, password: 'Test123!' })
      ).body.accessToken as string;
    }
  });
  beforeEach(async () => {
    process.env.DISABLE_CRON = 'false';
    await runs().deleteMany({});
    await m('ClassEntity').deleteMany({});
  });
  afterEach(() => {
    process.env.DISABLE_CRON = 'true';
    jest.restoreAllMocks();
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('chỉ admin đọc được; không lưu đệm', async () => {
    await get().expect(401);
    for (const who of ['teacher', 'student', 'parent'])
      await get(who).expect(403);
    await get('admin').expect(200).expect('Cache-Control', 'no-store');
  });

  it('vừa khởi động lần đầu: đủ hai cron, chưa chạy lần nào, chưa tính là trễ', async () => {
    await restart();
    const never = {
      status: 'never',
      lastStartedAt: null,
      lastFinishedAt: null,
      lastSuccessAt: null,
      isLate: false,
    };
    expect((await get('admin')).body).toEqual({
      checkedAt: expect.any(String),
      items: [
        {
          job: 'attendance-scan',
          name: 'Quét điểm danh, ghi vắng và báo phụ huynh',
          lateAfterMinutes: 60,
          ...never,
        },
        {
          job: 'attendance-remind',
          name: 'Nhắc giáo viên điểm danh',
          lateAfterMinutes: 30,
          ...never,
        },
        {
          job: 'class-auto-complete',
          name: 'Đóng lớp đã quá ngày kết thúc',
          lateAfterMinutes: 1560,
          ...never,
        },
        {
          job: 'leave-image-cleanup',
          name: 'Dọn ảnh đơn xin nghỉ chưa gửi',
          lateAfterMinutes: 180,
          ...never,
        },
        {
          job: 'receipt-numbers',
          name: 'Cấp nốt số biên lai còn thiếu',
          lateAfterMinutes: 60,
          ...never,
        },
        {
          job: 'tuition-reminder',
          name: 'Nhắc học phí sắp đến hạn và quá hạn',
          lateAfterMinutes: 1560,
          ...never,
        },
      ],
    });
  });

  it('khởi động lại nhiều lần mà cron chưa chạy lần nào: quá 26 giờ thì trễ', async () => {
    await restart();
    await set('class-auto-complete', { watchedSince: ago(26 * 60 - 1) });
    for (let i = 0; i < 3; i++) await restart();
    expect((await row('class-auto-complete')).isLate).toBe(false);
    const watchedSince = ago(26 * 60 + 1);
    await set('class-auto-complete', { watchedSince });
    for (let i = 0; i < 3; i++) await restart();
    expect(await row('class-auto-complete')).toMatchObject({
      status: 'never',
      isLate: true,
    });
    const doc = await runs().findOne({ _id: 'class-auto-complete' });
    expect(doc!.watchedSince).toEqual(watchedSince);
    // Cron kia tính riêng.
    expect((await row('attendance-scan')).isLate).toBe(false);
  });

  it('chạy xong: success, có giờ bắt đầu, kết thúc; quá 60 phút không có lượt mới thì trễ', async () => {
    await restart();
    const before = Date.now();
    await scan();
    const done = await row('attendance-scan');
    expect(done).toMatchObject({ status: 'success', isLate: false });
    const [start, end] = [done.lastStartedAt, done.lastFinishedAt].map((t) =>
      Date.parse(t!),
    );
    expect(start).toBeGreaterThanOrEqual(before);
    expect(end).toBeGreaterThanOrEqual(start);
    expect(done.lastSuccessAt).toBe(done.lastFinishedAt);

    await set('attendance-scan', { lastSuccessAt: ago(59) });
    expect((await row('attendance-scan')).isLate).toBe(false);
    await set('attendance-scan', { lastSuccessAt: ago(61) });
    expect((await row('attendance-scan')).isLate).toBe(true);
  });

  it('đang chạy: running, chưa có giờ kết thúc; server tắt giữa chừng thì vẫn bị tính trễ', async () => {
    let finish = () => {};
    jest
      .spyOn(app.get(AttendanceService), 'runAttendanceScan')
      .mockImplementation(() => new Promise<void>((done) => (finish = done)));
    await set('attendance-scan', {
      lastSuccessAt: ago(61),
      lastFinishedAt: ago(61),
    });
    const running = scan();
    let now = await row('attendance-scan');
    while (now.status !== 'running') now = await row('attendance-scan');
    expect(now).toMatchObject({ lastFinishedAt: null, isLate: true });
    expect(now.lastStartedAt).toBeTruthy();
    finish();
    await running;
    expect(await row('attendance-scan')).toMatchObject({
      status: 'success',
      isLate: false,
    });
  });

  it('lượt chạy lỗi: failed, giữ lần thành công trước, không trả nội dung lỗi; lỗi vẫn ném ra ngoài', async () => {
    const lastSuccessAt = ago(30);
    await set('attendance-scan', { lastSuccessAt });
    jest
      .spyOn(app.get(AttendanceService), 'runAttendanceScan')
      .mockRejectedValue(new Error('chi tiết kỹ thuật'));
    await expect(scan()).rejects.toThrow('chi tiết kỹ thuật');
    const failed = await row('attendance-scan');
    expect(failed).toMatchObject({
      status: 'failed',
      lastSuccessAt: lastSuccessAt.toISOString(),
      isLate: false,
    });
    expect(failed.lastFinishedAt).toBeTruthy();
    expect(JSON.stringify(failed)).not.toContain('kỹ thuật');
    expect(JSON.stringify(await runs().find().toArray())).not.toContain(
      'kỹ thuật',
    );
    // Lỗi liên tục quá ngưỡng thì trễ, dù vẫn đang chạy đều.
    await set('attendance-scan', { lastSuccessAt: ago(61) });
    await expect(scan()).rejects.toThrow();
    expect((await row('attendance-scan')).isLate).toBe(true);
  });

  it('bản BE khác đang giữ khoá: lượt bị bỏ qua không được ghi', async () => {
    await restart();
    const conn = app.get<Connection>(getConnectionToken());
    await acquireJobLock(conn, 'attendance-scan', 60_000, 'may-khac');
    await scan();
    expect((await row('attendance-scan')).status).toBe('never');
    await releaseJobLock(conn, 'attendance-scan', 'may-khac');
  });

  it('đóng lớp: một lớp lỗi thì các lớp còn lại vẫn được đóng, cả lượt là failed, log ghi id lớp hỏng', async () => {
    const [a, broken, b] = await m('ClassEntity').create(
      ['A', 'Hỏng', 'B'].map((name) => ({
        name,
        status: 'active',
        endDate: ago(5 * 24 * 60),
      })),
    );
    const real = m('ClassEntity').findByIdAndUpdate.bind(m('ClassEntity'));
    const update = jest
      .spyOn(m('ClassEntity'), 'findByIdAndUpdate')
      .mockImplementation(((id: string, ...rest: [object]) => {
        if (id === String(broken._id)) throw new Error('mất kết nối');
        return real(id, ...rest);
      }) as never);
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    await expect(closeClasses()).rejects.toThrow(String(broken._id));
    expect(log.mock.calls.flat().join('\n')).toContain(String(broken._id));
    const statusOf = async (cls: { _id: unknown }) =>
      (await m('ClassEntity').findById(cls._id).lean<{ status: string }>())!
        .status;
    expect([await statusOf(a), await statusOf(b)]).toEqual([
      'completed',
      'completed',
    ]);
    expect(await statusOf(broken)).toBe('active');
    expect((await row('class-auto-complete')).status).toBe('failed');

    // Lượt sau làm nốt lớp còn lại.
    update.mockRestore();
    await closeClasses();
    expect(await statusOf(broken)).toBe('completed');
    expect((await row('class-auto-complete')).status).toBe('success');
    // Không có lớp nào hết hạn cũng là một lượt thành công.
    await runs().deleteMany({});
    await closeClasses();
    expect((await row('class-auto-complete')).status).toBe('success');
  });

  it('không ghi được job_runs: cron vẫn chạy, BE vẫn khởi động', async () => {
    const collection = Object.getPrototypeOf(runs()) as {
      updateOne: (...args: unknown[]) => unknown;
    };
    const real = collection.updateOne;
    jest.spyOn(collection, 'updateOne').mockImplementation(function (
      this: { collectionName?: string; name?: string },
      ...args: unknown[]
    ) {
      if ((this.collectionName ?? this.name) === 'job_runs')
        return Promise.reject(new Error('mất kết nối'));
      return real.apply(this, args);
    });
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const work = jest.spyOn(app.get(AttendanceService), 'runAttendanceScan');
    await restart();
    await scan();
    expect(work).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();
    expect(await runs().countDocuments()).toBe(0);
  });

  it('DISABLE_CRON=true: không ghi gì; chưa từng theo dõi thì báo trễ', async () => {
    process.env.DISABLE_CRON = 'true';
    await restart();
    await scan();
    await closeClasses();
    expect(await runs().countDocuments()).toBe(0);
    expect(await row('attendance-scan')).toMatchObject({
      status: 'never',
      isLate: true,
    });
  });
});
