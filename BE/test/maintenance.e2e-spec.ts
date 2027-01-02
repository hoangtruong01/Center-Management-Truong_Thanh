/**
 * PLT-20: chế độ bảo trì.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { PayOS } from '@payos/node';
import * as bcrypt from 'bcrypt';
import * as jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AttendanceService } from '../src/attendance/attendance.service';
import { ChatGateway } from '../src/chat/chat.gateway';
import { AppValidationPipe } from '../src/common/validation';
import { MaintenanceService } from '../src/maintenance/maintenance.service';
import { TuitionNoticesService } from '../src/payment-requests/tuition-notices.service';

type Json = Record<string, any>;

describe('PLT-20: bảo trì (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let service: MaintenanceService;
  const id: Record<string, string> = {};
  const token: Record<string, string> = {};
  const refresh: Record<string, string> = {};
  const MIN = 60_000;
  const PASSWORD = 'Test123!';
  const MESSAGE = 'Trung tâm nâng cấp hệ thống.';

  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const http = () => request(app.getHttpServer());
  const call = (
    method: 'get' | 'post' | 'put',
    url: string,
    who?: string,
    body?: object,
  ) => {
    const req = http()[method](url);
    if (who) void req.set('Authorization', `Bearer ${token[who]}`);
    return req.send(body);
  };
  const login = (who: string, password = PASSWORD) =>
    http()
      .post('/auth/login')
      .send({ email: `${who}@plt20.test`, password });
  const soon = (minutes = 60) =>
    new Date(Date.now() + minutes * MIN).toISOString();
  const start = (expectedEndAt: string | null = null, message = MESSAGE) =>
    call('post', '/admin/maintenance/start', 'admin', {
      message,
      expectedEndAt,
    });
  const stop = () => call('post', '/admin/maintenance/stop', 'admin');
  /** Coi như đã qua 10 giây kể từ lần đọc trước. */
  const expire = () => {
    (service as unknown as { checkedAt: number }).checkedAt = 0;
  };
  const closed = (expectedEndAt: string | null = null) => ({
    statusCode: 503,
    code: 'MAINTENANCE',
    message: MESSAGE,
    expectedEndAt,
  });
  const sign = (who: string, role: string, options: jwt.SignOptions) =>
    jwt.sign({ sub: id[who], role, tv: 0 }, 'test-secret', options);

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    Object.assign(process.env, {
      MONGODB_URI: mongo.getUri(),
      JWT_SECRET: 'test-secret',
      REFRESH_JWT_SECRET: 'test-refresh',
      PAYOS_CLIENT_ID: 'e2e-client',
      PAYOS_API_KEY: 'e2e-api-key',
      PAYOS_CHECKSUM_KEY: 'e2e-checksum-key',
      DISABLE_CRON: 'true',
    });
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();
    service = app.get(MaintenanceService);
    await m('User').init();
    await m('Notification').init();
    await m('Attendance').init();
    const passwordHash = bcrypt.hashSync(PASSWORD, 4);
    for (const [name, role] of [
      ['admin', 'admin'],
      ['admin2', 'admin'],
      ['gv', 'teacher'],
      ['hs', 'student'],
      ['ph', 'parent'],
    ]) {
      const user = await m('User').create({
        name: `Tên ${name}`,
        email: `${name}@plt20.test`,
        role,
        status: 'active',
        passwordHash,
        ...(name === 'ph' ? { childrenIds: [id.hs] } : {}),
      });
      id[name] = String(user._id);
      const { body } = await login(name).expect(201);
      token[name] = body.accessToken;
      refresh[name] = body.refreshToken;
    }
  });

  beforeEach(async () => {
    await m('Maintenance').deleteMany({});
    expire();
    await service.current();
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    delete process.env.DISABLE_CRON;
    await app?.close();
    await mongo?.stop();
  });

  // ---------------- bật, tắt ----------------

  it('chưa dùng lần nào; lưu nội dung không bật; bật, tắt có lịch sử', async () => {
    const empty = {
      enabled: false,
      message: null,
      expectedEndAt: null,
      startedAt: null,
      startedBy: null,
      history: [],
    };
    const get = () => call('get', '/admin/maintenance', 'admin').expect(200);
    expect((await get()).body).toEqual(empty);

    const expectedEndAt = soon();
    const saved = await call('put', '/admin/maintenance', 'admin', {
      message: `  ${MESSAGE} `,
      expectedEndAt,
    }).expect(200);
    expect(saved.body).toEqual({ ...empty, message: MESSAGE, expectedEndAt });
    // Nội dung soạn sẵn không lộ ra ngoài
    expect((await call('get', '/app/config')).body.maintenance).toEqual({
      enabled: false,
      message: null,
      expectedEndAt: null,
    });
    await call('get', '/users/me/profile', 'hs').expect((res) =>
      expect(res.status).not.toBe(503),
    );

    const on = await start(expectedEndAt).expect(200);
    expect(on.body).toMatchObject({
      enabled: true,
      message: MESSAGE,
      expectedEndAt,
      startedAt: expect.any(String),
      startedBy: { id: id.admin, name: 'Tên admin' },
      history: [
        {
          id: expect.any(String),
          startedAt: on.body.startedAt,
          endedAt: null,
          startedBy: { id: id.admin, name: 'Tên admin' },
          endedBy: null,
        },
      ],
    });
    const config = await call('get', '/app/config').expect(200);
    expect(config.body.maintenance).toEqual({
      enabled: true,
      message: MESSAGE,
      expectedEndAt,
    });
    expect(config.headers['cache-control']).toBe('no-store');

    const off = await call('post', '/admin/maintenance/stop', 'admin2').expect(
      200,
    );
    expect(off.body).toMatchObject({
      enabled: false,
      startedAt: null,
      startedBy: null,
      history: [
        {
          endedAt: expect.any(String),
          endedBy: { id: id.admin2, name: 'Tên admin2' },
        },
      ],
    });
    expect((await stop().expect(200)).body.history).toHaveLength(1);
    await call('get', '/notifications', 'hs').expect(200);
  });

  it('nhiều admin cùng bật rồi cùng tắt: chỉ một lần bảo trì', async () => {
    await Promise.all(Array.from({ length: 6 }, () => start().expect(200)));
    const on = await call('get', '/admin/maintenance', 'admin');
    expect(on.body.history).toHaveLength(1);
    // Đang chạy thì bật lại không đổi nội dung, PUT thì đổi
    await start(null, 'Khác');
    expect((await call('get', '/app/config')).body.maintenance.message).toBe(
      MESSAGE,
    );
    await call('put', '/admin/maintenance', 'admin', { message: 'Khác' });
    expect((await call('get', '/app/config')).body.maintenance).toEqual({
      enabled: true,
      message: 'Khác',
      expectedEndAt: null,
    });
    await Promise.all(Array.from({ length: 4 }, () => stop().expect(200)));
    await start();
    const again = await call('get', '/admin/maintenance', 'admin');
    expect(again.body.history).toHaveLength(2);
    expect(again.body.history[0].endedAt).toBeNull();
    expect(again.body.history[1].endedAt).not.toBeNull();
  });

  it('kiểm dữ liệu gửi lên và quyền', async () => {
    const post = (body: object) =>
      call('post', '/admin/maintenance/start', 'admin', body);
    for (const body of [
      {},
      { message: '   ' },
      { message: 'x'.repeat(201) },
      { message: 'a', expectedEndAt: 'mai' },
      { message: 'a', expectedEndAt: '2099-01-01T10:00' }, // thiếu múi giờ
    ]) {
      expect((await post(body).expect(400)).body.code).toBe(
        'VALIDATION_FAILED',
      );
    }
    for (const expectedEndAt of [soon(-1), '2099-13-45T10:00:00Z']) {
      const res = await post({ message: 'a', expectedEndAt }).expect(400);
      expect(res.body.code).toBe('MAINTENANCE_END_INVALID');
    }
    // Giờ đang lưu đã qua: vẫn sửa được lời nhắn
    const past = soon(-5);
    await m('Maintenance').create({
      _id: 'current',
      message: 'cũ',
      expectedEndAt: past,
      runs: [],
    });
    const put = (expectedEndAt: string) =>
      call('put', '/admin/maintenance', 'admin', {
        message: 'mới',
        expectedEndAt,
      });
    expect((await put(past).expect(200)).body.message).toBe('mới');
    await put(soon(-4)).expect(400);

    for (const who of ['gv', 'hs', 'ph']) {
      await call('get', '/admin/maintenance', who).expect(403);
      await call('post', '/admin/maintenance/start', who, {
        message: 'a',
      }).expect(403);
      await call('post', '/admin/maintenance/stop', who).expect(403);
    }
    await call('get', '/admin/maintenance').expect(401);
    expect((await service.current()).enabled).toBe(false);
  });

  // ---------------- chặn ----------------

  it('mọi API trả 503 cho người không phải admin, kể cả chưa đăng nhập', async () => {
    const expectedEndAt = soon();
    await start(expectedEndAt);
    for (const [method, url] of [
      ['get', '/notifications'],
      ['get', '/payments/my'],
      ['get', '/classes?page=1'],
      ['post', '/attendance/bulk'],
      ['get', '/khong-co-route-nay'],
      ['post', '/admin/maintenance/stop'],
    ] as const) {
      for (const who of ['gv', 'hs', 'ph', undefined]) {
        const res = await call(method, url, who).expect(503);
        expect(res.body).toEqual(closed(expectedEndAt));
        expect(res.headers['cache-control']).toBe('no-store');
      }
    }
    for (const url of ['/auth/contact-admin', '/auth/register']) {
      await call('post', url, undefined, {}).expect(503);
    }
    await call('get', '/notifications', 'admin').expect(200);
    await call('get', '/users?page=1', 'admin').expect(200);
  });

  it('route ngoại lệ vẫn mở', async () => {
    await start();
    for (const url of ['/health', '/HEALTH/', '/app/config?x=1', '/branches']) {
      await call('get', url).expect(200);
    }
    await call('get', '/payments/payos/return?orderCode=1').expect(302);
    await call('post', '/auth/validate-login', undefined, {
      email: 'a@b.vn',
      role: 'student',
    }).expect((res) => expect(res.status).not.toBe(503));
    await call('post', '/auth/forgot-password', undefined, {
      email: 'admin2@plt20.test',
    }).expect(201);
    // Chỉ mở đúng route, không mở cả nhánh
    await call('get', `/branches/${String(new Types.ObjectId())}`).expect(503);
    await call('post', '/branches', undefined, {}).expect(503);
  });

  it('token admin hết hạn thì 401 để làm mới; không giả được admin bằng token', async () => {
    await start();
    const as = (value: string) =>
      http().get('/notifications').set('Authorization', `Bearer ${value}`);
    await as(sign('admin', 'admin', { expiresIn: -10 })).expect(401);
    await as(sign('hs', 'student', { expiresIn: -10 })).expect(503);
    // Vai trò lấy từ database: token còn ghi admin nhưng nay là học sinh
    await as(sign('hs', 'admin', { expiresIn: 600 })).expect(503);
    await as(jwt.sign({ sub: id.admin }, 'khoa-khac')).expect(503);
    await as(jwt.sign({ sub: 'x' }, 'test-secret')).expect(503);
  });

  // ---------------- đăng nhập, phiên ----------------

  it('đăng nhập: sai mật khẩu báo như cũ, không phải admin 503 và không mở phiên', async () => {
    await start();
    const sessions = () => m('RefreshSession').countDocuments({});
    const before = await sessions();
    expect((await login('hs', 'SaiMatKhau1').expect(401)).body.code).toBe(
      'AUTH_INVALID_CREDENTIALS',
    );
    for (const who of ['gv', 'hs', 'ph']) {
      const res = await login(who).expect(503);
      expect(res.body).toEqual(closed());
    }
    expect(await sessions()).toBe(before);
    const ok = await login('admin2').expect(201);
    expect(ok.body.accessToken).toEqual(expect.any(String));
  });

  it('làm mới token: 503 nhưng không mất phiên, hết bảo trì dùng tiếp token cũ', async () => {
    await start();
    const renew = (refreshToken: string) =>
      http().post('/auth/refresh').send({ refreshToken });
    for (let i = 0; i < 3; i++) {
      expect((await renew(refresh.hs).expect(503)).body.code).toBe(
        'MAINTENANCE',
      );
    }
    await renew(refresh.admin).expect(201);
    await renew('hỏng').expect(401);
    await stop();
    await call('get', '/notifications', 'hs').expect(200);
    await renew(refresh.hs).expect(201);
  });

  it('đăng xuất được trong lúc bảo trì', async () => {
    const { body } = await login('ph').expect(201);
    await start();
    const { refreshToken } = body;
    await http().post('/auth/logout').send({ refreshToken }).expect(201);
    await stop();
    await http().post('/auth/refresh').send({ refreshToken }).expect(401);
  });

  // ---------------- PayOS ----------------

  it('webhook PayOS vẫn ghi nhận tiền và cấp biên lai', async () => {
    await start();
    const orderCode = 1766000000200001;
    const payment = await m('Payment').create({
      requestIds: [new Types.ObjectId()],
      paidBy: id.ph,
      studentId: id.hs,
      amount: 500_000,
      method: 'PAYOS',
      status: 'pending',
      vnpTxnRef: `PAYOS_${orderCode}`,
    });
    const data = {
      orderCode,
      amount: 500_000,
      description: 'Hoc phi',
      reference: 'FT1',
      transactionDateTime: '2027-01-12 22:30:00',
      code: '00',
      desc: 'success',
    };
    const signature = await new PayOS({
      clientId: 'e2e-client',
      apiKey: 'e2e-api-key',
      checksumKey: 'e2e-checksum-key',
    }).crypto.createSignatureFromObj(data, 'e2e-checksum-key');
    await http()
      .post('/payments/payos/webhook')
      .send({ code: '00', desc: 'success', success: true, data, signature })
      .expect(200);
    expect(await m('Payment').findById(payment._id).lean()).toMatchObject({
      status: 'success',
      receiptNo: expect.stringMatching(/^BL-/),
    });
  });

  // ---------------- bộ nhớ và database ----------------

  it('khởi động lại vẫn bảo trì; máy chủ khác bật, tắt thì biết trong 10 giây', async () => {
    await start();
    const other = new MaintenanceService(m('Maintenance'));
    await other.onModuleInit();
    expect((await other.current()).enabled).toBe(true);
    await other.stop({ id: id.admin2, name: 'Tên admin2' });
    await call('get', '/notifications', 'hs').expect(503); // chưa tới lượt đọc lại
    expire();
    await call('get', '/notifications', 'hs').expect(200);
  });

  it('mỗi 10 giây chỉ đọc database một lần; đọc lỗi thì giữ trạng thái đã biết', async () => {
    await start();
    const read = jest.spyOn(m('Maintenance'), 'findById');
    for (let i = 0; i < 5; i++) await call('get', '/app/config').expect(200);
    expect(read).not.toHaveBeenCalled();
    read.mockImplementation(() => {
      throw new Error('mất kết nối');
    });
    expire();
    for (let i = 0; i < 3; i++)
      await call('get', '/notifications', 'hs').expect(503);
    expect(read).toHaveBeenCalledTimes(1);

    read.mockRestore();
    await stop();
    jest.spyOn(m('Maintenance'), 'findById').mockImplementation(() => {
      throw new Error('mất kết nối');
    });
    expire();
    await call('get', '/notifications', 'hs').expect(200);
  });

  it('database treo: request chờ tối đa 2 giây rồi dùng trạng thái đã biết', async () => {
    jest.spyOn(m('Maintenance'), 'findById').mockReturnValue({
      lean: () => ({ exec: () => new Promise(() => undefined) }),
    } as never);
    expire();
    const from = Date.now();
    await call('get', '/app/config').expect(200);
    expect(Date.now() - from).toBeLessThan(4_000);
    const second = Date.now();
    await call('get', '/app/config').expect(200);
    expect(Date.now() - second).toBeLessThan(1_000);
  });

  // ---------------- chat ----------------

  const connect = async (who: string) => {
    const socket = {
      id: `sock-${who}`,
      data: {} as Json,
      handshake: { auth: { token: token[who] }, headers: {} },
      join: jest.fn(async () => undefined),
      disconnect: jest.fn(),
      emit: jest.fn(),
    };
    await app.get(ChatGateway).handleConnection(socket as never);
    return socket;
  };

  it('socket: từ chối người không phải admin, báo rồi ngắt người đang mở', async () => {
    const gateway = app.get(ChatGateway);
    const hs = await connect('hs');
    const admin = await connect('admin');
    expect(hs.join).toHaveBeenCalled();
    const real = gateway.server;
    const waiting = { ...hs, data: {}, emit: jest.fn(), disconnect: jest.fn() };
    gateway.server = {
      to: () => ({ emit: jest.fn() }),
      sockets: {
        sockets: new Map<string, unknown>([
          ['1', hs],
          ['2', admin],
          ['3', waiting],
        ]),
      },
    } as never;
    try {
      for (const s of [hs, admin]) s.emit.mockClear();
      await start();
      const status = { enabled: true, message: MESSAGE, expectedEndAt: null };
      expect(hs.emit).toHaveBeenCalledWith('maintenance', status);
      expect(hs.disconnect).toHaveBeenCalledTimes(1);
      expect(hs.emit.mock.invocationCallOrder[0]).toBeLessThan(
        hs.disconnect.mock.invocationCallOrder[0],
      );
      expect(admin.emit).toHaveBeenCalledWith('maintenance', status);
      expect(admin.disconnect).not.toHaveBeenCalled();
      expect(waiting.emit).not.toHaveBeenCalled();

      const late = await connect('ph');
      expect(late.emit).toHaveBeenCalledWith('maintenance', status);
      expect(late.disconnect).toHaveBeenCalled();
      expect(late.join).not.toHaveBeenCalled();
      const lateAdmin = await connect('admin2');
      expect(lateAdmin.join).toHaveBeenCalled();

      await stop();
      expect(admin.emit).toHaveBeenLastCalledWith('maintenance', {
        enabled: false,
        message: null,
        expectedEndAt: null,
      });
    } finally {
      gateway.server = real;
    }
  });

  // ---------------- việc chạy theo giờ ----------------

  it('quét điểm danh và nhắc học phí nghỉ khi bảo trì, xong thì chạy tiếp', async () => {
    const attendance = app.get(AttendanceService);
    const tuition = app.get(TuitionNoticesService);
    const scan = jest
      .spyOn(attendance, 'runAttendanceScan')
      .mockResolvedValue();
    const remind = jest.spyOn(tuition, 'remind').mockResolvedValue();
    const tick = async () => {
      await attendance.handleScheduledAttendanceScan();
      await tuition.handleReminders();
    };
    process.env.DISABLE_CRON = 'false';
    try {
      await start();
      await tick();
      expect(scan).not.toHaveBeenCalled();
      expect(remind).not.toHaveBeenCalled();
      await stop();
      await tick();
      expect(scan).toHaveBeenCalledTimes(1);
      expect(remind).toHaveBeenCalledTimes(1);
    } finally {
      process.env.DISABLE_CRON = 'true';
    }
  });

  // ---------------- hạn tự ghi vắng ----------------

  describe('hạn tự ghi vắng', () => {
    let classId: unknown;
    const END = new Date('2027-01-10T12:00:00Z').getTime(); // 19:00 giờ VN
    const at = (minutes: number) => new Date(END + minutes * MIN);

    const lesson = async (endMinutes: number) =>
      String(
        (
          await m('Session').create({
            classId,
            teacherId: id.gv,
            startTime: at(endMinutes - 90),
            endTime: at(endMinutes),
            status: 'approved',
            type: 'makeup',
          })
        )._id,
      );
    const maintained = async (from: number, to: number) => {
      await m('Maintenance').create({
        _id: 'current',
        runs: [{ startedAt: at(from), endedAt: at(to) }],
      });
      expire();
      await service.current();
    };
    const scan = (minutes: number) =>
      app.get(AttendanceService).runAttendanceScan(at(minutes));
    const absent = (sessionId: string) =>
      m('Attendance').countDocuments({ sessionId, status: 'absent' });
    const told = () =>
      m('Notification').countDocuments({
        userId: id.ph,
        dedupeKey: /^attendance:(?!remind)/,
      });

    beforeEach(async () => {
      await Promise.all(
        ['Session', 'Attendance', 'Notification', 'ClassEntity'].map((n) =>
          m(n).deleteMany({}),
        ),
      );
      classId = (
        await m('ClassEntity').create({
          name: 'Toán 9A',
          status: 'active',
          teacherId: id.gv,
          studentIds: [id.hs],
          enrollments: [
            {
              studentId: id.hs,
              enrolledAt: new Date('2026-01-01'),
              enrolledAtSource: 'exact',
            },
          ],
        })
      )._id;
    });

    it('cộng thời gian bảo trì: xong 19:00, bảo trì 19:10 đến 21:10 thì 21:30 mới ghi vắng', async () => {
      const sessionId = await lesson(0);
      await maintained(10, 130);
      await scan(130);
      await scan(149);
      expect(await absent(sessionId)).toBe(0);
      await scan(150);
      expect(await absent(sessionId)).toBe(1);
      expect(await told()).toBe(1);
      await scan(165);
      expect(await told()).toBe(1);
    });

    it('hết hạn ngay trước khi bảo trì: bảo trì xong vẫn ghi vắng và báo phụ huynh', async () => {
      const sessionId = await lesson(0);
      await maintained(35, 35 + 5 * 60); // cron chưa kịp chạy từ phút 30
      await scan(35 + 5 * 60 + 5);
      expect(await absent(sessionId)).toBe(1);
      expect(await told()).toBe(1);
    });

    it('bảo trì trong lượt 1: lượt 1 kéo dài đúng thời gian bị mất, hạn ghi vắng giữ nguyên', async () => {
      const sessionId = await lesson(0);
      await maintained(-60, -50); // 18:00 đến 18:10
      const { marking } = (
        await call('get', `/attendance/session/${sessionId}/students`, 'gv').expect(200)
      ).body;
      const windows = [
        { opensAt: at(-90).toISOString(), closesAt: at(-20).toISOString() },
        { opensAt: at(-15).toISOString(), closesAt: at(30).toISOString() },
      ];
      expect(marking.windows).toEqual(windows);
      await scan(29);
      expect(await absent(sessionId)).toBe(0);
      await scan(30);
      expect(await absent(sessionId)).toBe(1);
    });

    it('đang bảo trì: buổi vừa xong không hiện là vắng ở danh sách', async () => {
      const now = Date.now();
      const session = await m('Session').create({
        classId,
        teacherId: id.gv,
        startTime: new Date(now - 210 * MIN),
        endTime: new Date(now - 120 * MIN),
        status: 'approved',
        type: 'makeup',
      });
      await m('Maintenance').create({
        _id: 'current',
        message: MESSAGE,
        runs: [{ startedAt: new Date(now - 110 * MIN), endedAt: null }],
      });
      expire();
      const list = async () =>
        (
          await call(
            'get',
            `/attendance/session/${String(session._id)}/students`,
            'admin',
          ).expect(200)
        ).body;
      const during = await list();
      expect(during.students[0].status).toBeNull();
      expect(Date.parse(during.autoAbsentAt)).toBeGreaterThan(Date.now());
      await m('Maintenance').deleteMany({});
      expire();
      expect((await list()).students[0].status).toBe('absent');
    });
  });
});
