import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { TuitionNoticesService } from '../src/payment-requests/tuition-notices.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { pushTextFor } from '../src/push/push.service';

type Json = any;

/** NTF-01: báo khoản học phí mới, nhắc theo hạn nộp, isOverdue. */
describe('NTF-01: thông báo học phí (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let notices: TuitionNoticesService;
  let connection: Connection;
  let seq = 0;
  const tokens = new Map<string, string>();
  let admin: Json;

  const m = (name: string) => app.get<Model<any>>(getModelToken(name));
  const newUser = (role: string, extra: Json = {}) => {
    const n = ++seq;
    return m('User').create({
      name: `${role} ${n}`,
      email: `${role}${n}@ntf01.test`,
      role,
      status: 'active',
      passwordHash: bcrypt.hashSync('Test123!', 4),
      ...extra,
    });
  };
  const tokenOf = async (who: Json): Promise<string> => {
    const id = String(who._id);
    if (!tokens.has(id)) {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: who.email, password: 'Test123!' });
      tokens.set(id, res.body.accessToken);
    }
    return tokens.get(id)!;
  };
  const call = async (method: 'get' | 'patch', url: string, who: Json) => {
    const token = await tokenOf(who);
    return request(app.getHttpServer())[method](url).auth(token, { type: 'bearer' });
  };
  const open = async (classId: unknown, extra: Json = {}, key = String(++seq)) => {
    const token = await tokenOf(admin);
    return request(app.getHttpServer())
      .post('/payment-requests/class')
      .auth(token, { type: 'bearer' })
      .set('Idempotency-Key', key)
      .send({
        classId: String(classId),
        title: 'Học phí tháng 1',
        amount: 600_000,
        ...extra,
      });
  };
  const notesOf = (user: Json): Promise<Json[]> =>
    m('Notification').find({ userId: user._id }).sort({ createdAt: 1 }).lean();

  /** Một em có phụ huynh. */
  const family = async () => {
    const student = await newUser('student');
    const parent = await newUser('parent', { childrenIds: [String(student._id)] });
    return { student, parent };
  };
  /** Khoản thu ghi thẳng, tạo từ hôm trước, hạn là 07:00 giờ VN của ngày truyền vào. */
  const charge = async (student: Json, due: string | null, extra: Json = {}) => {
    const { classStatus = 'active', neverApproved, approvedAt, createdAt, ...rest } = extra;
    const classId = new Types.ObjectId();
    const dueDate = due ? new Date(`${due}T00:00:00Z`) : undefined;
    const cls = await m('ClassPaymentRequest').create({
      classId,
      title: 'Học phí tháng 1',
      amount: 600_000,
      dueDate,
      createdBy: admin._id,
      className: 'Toán 9A',
      totalStudents: 1,
      status: classStatus,
      neverApproved,
      financialSnapshot: { riskLevel: 'green', exceptionApprovedAt: approvedAt },
    });
    const doc = await m('StudentPaymentRequest').create({
      classPaymentRequestId: cls._id,
      classId,
      studentId: student._id,
      studentName: student.name,
      className: 'Toán 9A',
      title: 'Học phí tháng 1',
      baseAmount: 600_000,
      finalAmount: 600_000,
      dueDate,
      ...rest,
    });
    await m('StudentPaymentRequest').collection.updateOne(
      { _id: doc._id },
      { $set: { createdAt: createdAt ?? new Date('2026-12-01T00:00:00Z') } },
    );
    return doc;
  };
  /** 08:00 giờ VN. */
  const at8 = (day: string) => new Date(`${day}T01:00:00Z`);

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
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    notices = app.get(TuitionNoticesService);
    connection = app.get(getConnectionToken());
    await Promise.all([m('Notification').init(), m('User').init(), m('ClassPaymentRequest').init()]);
    admin = await newUser('admin');
  });
  beforeEach(async () => {
    await Promise.all(
      ['Notification', 'StudentPaymentRequest', 'ClassPaymentRequest'].map((n) =>
        m(n).deleteMany({}),
      ),
    );
    await connection.collection('job_runs').deleteMany({});
  });
  afterEach(() => {
    process.env.DISABLE_CRON = 'true';
    jest.restoreAllMocks();
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('khoản mới', () => {
    const classOf = (students: Json[]) =>
      m('ClassEntity').create({
        name: `Lý ${++seq}`,
        teacherId: new Types.ObjectId(),
        studentIds: students.map((s) => s._id),
      });

    it('tạo khoản: HS và PH mỗi người một thông báo, mở đúng khoản; gửi lại cùng khoá không báo thêm', async () => {
      const { student, parent } = await family();
      const cls = await classOf([student]);
      const body = { dueDate: '2027-02-10' };
      for (let i = 0; i < 2; i++) {
        const req = await open(cls._id, body, 'khoa-1');
        expect(req.status).toBe(201);
        expect(Object.keys(req.body).sort()).toEqual(['classRequest', 'studentCount']);
      }
      const [row] = await m('StudentPaymentRequest').find().lean();
      const same = {
        type: 'info',
        title: 'Có khoản học phí mới',
        studentId: student._id,
        link: `/(tabs)/payments?child=${student._id}&request=${row._id}`,
      };
      const line = `Học phí tháng 1 lớp ${cls.name}`;
      const mine = await notesOf(student);
      expect(mine).toEqual([expect.objectContaining(same)]);
      expect(mine[0].body).toBe(`${line}: 600.000đ, hạn nộp 10/02/2027.`);
      const theirs = await notesOf(parent);
      expect(theirs).toEqual([expect.objectContaining(same)]);
      expect(theirs[0].body).toBe(
        `${line} của ${student.name}: 600.000đ, hạn nộp 10/02/2027.`,
      );
    });

    it('vượt trần học bổng: không báo lúc tạo, báo một lần khi duyệt', async () => {
      const { student, parent } = await family();
      await m('User').updateOne(
        { _id: student._id },
        { hasScholarship: true, scholarshipPercent: 50 },
      );
      const cls = await classOf([student]);
      const res = await open(cls._id, { capExceedPolicy: 'request_exception' });
      expect(res.body.classRequest.status).toBe('pending_exception');
      expect(await m('Notification').countDocuments()).toBe(0);
      const ok = await call(
        'patch',
        `/payment-requests/class/${res.body.classRequest._id}/exception/approve`,
        admin,
      );
      expect(ok.status).toBe(200);
      expect((await notesOf(student)).map((n) => n.title)).toEqual(['Có khoản học phí mới']);
      expect((await notesOf(parent))[0].body).toContain('300.000đ');
    });

    it('gửi thông báo lỗi: khoản thu vẫn tạo được', async () => {
      const { student } = await family();
      const cls = await classOf([student]);
      jest
        .spyOn(app.get(NotificationsService), 'createManyOnce')
        .mockRejectedValue(new Error('hỏng'));
      expect((await open(cls._id)).status).toBe(201);
    });
  });

  describe('nhắc theo hạn nộp', () => {
    it.each([
      ['2027-01-07', 'reminder', 'Học phí còn 3 ngày là đến hạn'],
      ['2027-01-10', 'reminder', 'Hôm nay là hạn đóng học phí'],
      ['2027-01-13', 'warning', 'Học phí đã quá hạn 3 ngày'],
      ['2027-01-17', 'warning', 'Học phí đã quá hạn 7 ngày'],
    ])('ngày %s: một thông báo cho phụ huynh, chạy lại không gửi thêm', async (day, type, title) => {
      const { student, parent } = await family();
      const row = await charge(student, '2027-01-10');
      await notices.remind(at8(day));
      await notices.remind(new Date(at8(day).getTime() + 3600_000));
      expect(await notesOf(parent)).toEqual([
        expect.objectContaining({
          type,
          title,
          body: `Học phí tháng 1 lớp Toán 9A của ${student.name}: 600.000đ, hạn nộp 10/01/2027.`,
          link: `/(tabs)/payments?child=${student._id}&request=${row._id}`,
          studentId: student._id,
        }),
      ]);
      expect(await notesOf(student)).toEqual([]);
      const row2 = await m('StudentPaymentRequest').findById(row._id).lean<Json>();
      expect(row2.status).toBe('pending');
    });

    it('ngày không rơi vào mốc nào, kể cả quá hạn từ lâu: không gửi', async () => {
      const { student } = await family();
      await charge(student, '2027-01-10');
      await charge(student, '2026-10-01');
      await charge(student, null);
      for (const day of ['06', '08', '09', '11', '12', '14', '16', '18', '30']) {
        await notices.remind(at8(`2027-01-${day}`));
      }
      expect(await m('Notification').countDocuments()).toBe(0);
    });

    it('tính theo ngày giờ VN, kể cả hạn sát nửa đêm', async () => {
      const a = await family();
      const b = await family();
      // 23:59 ngày 10 và 00:00 ngày 11 giờ VN.
      await charge(a.student, null, { dueDate: new Date('2027-01-10T16:59:59Z') });
      await charge(b.student, null, { dueDate: new Date('2027-01-10T17:00:00Z') });
      await notices.remind(at8('2027-01-10'));
      expect(await notesOf(a.parent)).toHaveLength(1);
      expect(await notesOf(b.parent)).toHaveLength(0);
    });

    it('em chưa có phụ huynh thì gửi em; phụ huynh đã lưu trữ coi như chưa có', async () => {
      const alone = await newUser('student');
      const { student, parent } = await family();
      await m('User').updateOne({ _id: parent._id }, { archivedAt: new Date() });
      await charge(alone, '2027-01-10');
      await charge(student, '2027-01-10');
      await notices.remind(at8('2027-01-10'));
      expect((await notesOf(alone))[0].body).toBe(
        'Học phí tháng 1 lớp Toán 9A: 600.000đ, hạn nộp 10/01/2027.',
      );
      expect(await notesOf(student)).toHaveLength(1);
      expect(await notesOf(parent)).toHaveLength(0);
    });

    it('nhiều khoản của một em gộp một thông báo, link không kèm khoản; hai con thì hai thông báo', async () => {
      const { student, parent } = await family();
      const second = await newUser('student');
      await m('User').updateOne(
        { _id: parent._id },
        { childrenIds: [String(student._id), String(second._id)] },
      );
      await charge(student, '2027-01-10');
      await charge(student, '2027-01-07', { title: 'Tài liệu' });
      await charge(second, '2027-01-13');
      await notices.remind(at8('2027-01-10'));
      const notes = await notesOf(parent);
      expect(notes).toHaveLength(2);
      const both = notes.find((n) => String(n.studentId) === String(student._id))!;
      expect(both).toMatchObject({
        type: 'warning',
        title: 'Có 2 khoản học phí cần thanh toán',
        link: `/(tabs)/payments?child=${student._id}`,
      });
      expect(both.body).toMatch(/Tài liệu lớp .*07\/01\/2027.*Học phí tháng 1 lớp .*10\/01\/2027/);
    });

    it('bỏ qua khoản đã đóng, đã huỷ, chờ duyệt, vừa tạo hoặc vừa duyệt hôm nay, HS lưu trữ', async () => {
      const day = '2027-01-10';
      const { student } = await family();
      await charge(student, day, { status: 'paid' });
      await charge(student, day, { status: 'cancelled' });
      await charge(student, day, { classStatus: 'cancelled' });
      await charge(student, day, { classStatus: 'pending_exception', neverApproved: true });
      await charge(student, day, { approvedAt: new Date('2027-01-10T00:30:00Z') });
      await charge(student, day, { createdAt: new Date('2027-01-09T17:00:00Z') });
      const gone = await family();
      await charge(gone.student, day);
      await m('User').updateOne({ _id: gone.student._id }, { archivedAt: new Date() });
      await notices.remind(at8(day));
      expect(await m('Notification').countDocuments()).toBe(0);
      // Duyệt từ hôm trước thì nhắc bình thường; bản ghi cũ trạng thái overdue cũng vậy.
      await charge(student, day, { approvedAt: new Date('2027-01-05T00:00:00Z') });
      await charge(student, day, { status: 'overdue' });
      await notices.remind(at8(day));
      expect((await m('Notification').find().lean<Json[]>()).map((n) => n.title)).toEqual([
        'Có 2 khoản học phí cần thanh toán',
      ]);
    });

    it('việc tự động: xong một lượt thì các giờ sau không chạy lại; lỗi thì giờ sau chạy bù; tắt cron thì không chạy', async () => {
      const remind = jest.spyOn(notices, 'remind');
      await notices.handleReminders();
      expect(remind).not.toHaveBeenCalled();

      process.env.DISABLE_CRON = 'false';
      remind.mockRejectedValueOnce(new Error('hỏng'));
      await expect(notices.handleReminders()).rejects.toThrow('hỏng');
      await notices.handleReminders();
      expect(remind).toHaveBeenCalledTimes(2);
      await notices.handleReminders();
      expect(remind).toHaveBeenCalledTimes(2);
      const tomorrow = new Date(Date.now() + 24 * 3600_000);
      await notices.handleReminders(tomorrow);
      expect(remind).toHaveBeenCalledTimes(3);
      const run = await connection
        .collection<Json>('job_runs')
        .findOne({ _id: 'tuition-reminder' });
      expect(run).toMatchObject({ status: 'success' });
    });
  });

  it('isOverdue ở API của gia đình và của admin; số chờ đóng đếm cả khoản overdue cũ', async () => {
    const { student, parent } = await family();
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const late = await charge(student, '2026-12-01');
    const paid = await charge(student, '2026-12-01', { status: 'paid' });
    const now = await charge(student, today);
    const old = await charge(student, '2026-11-01', { status: 'overdue' });
    const want = {
      [String(late._id)]: true,
      [String(paid._id)]: false,
      [String(now._id)]: false,
      [String(old._id)]: true,
    };
    const flags = (rows: Json[]) =>
      Object.fromEntries(rows.map((r) => [r._id, r.isOverdue]));
    const get = async (url: string, who: Json) => (await call('get', url, who)).body;

    expect(flags(await get('/payment-requests/my/all', student))).toEqual(want);
    const { [String(paid._id)]: _paid, ...unpaid } = want;
    expect(flags(await get('/payment-requests/my', student))).toEqual(unpaid);
    const [child] = await get('/payment-requests/my-children', parent);
    expect(flags(child.requests)).toEqual(want);
    for (const who of [admin, parent]) {
      expect((await get(`/payment-requests/${late._id}`, who)).isOverdue).toBe(true);
    }
    const list = await get(
      `/payment-requests/class/${old.classPaymentRequestId}/students`,
      admin,
    );
    expect(list).toMatchObject({ total: 1, paid: 0, pending: 1 });
    expect(list.students[0]).toMatchObject({
      isOverdue: true,
      studentId: { name: student.name },
    });
  });

  it('màn hình khoá không có số tiền, tên', () => {
    for (const dedupeKey of ['payment:opened:a:b', 'payment:reminder:b:2027-01-10']) {
      expect(
        pushTextFor({ _id: 'x', title: 'Học phí', body: 'An: 600.000đ', dedupeKey }),
      ).toEqual({
        title: 'Thông báo học phí',
        body: 'Có khoản học phí cần thanh toán. Mở ứng dụng để xem chi tiết.',
      });
    }
  });
});
