import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { AppValidationPipe } from '../src/common/validation';
import { openIndexConnection, syncIndexes } from '../src/scripts/sync-indexes';
import { addDaysToDateKey, vnDateKey, vnDateTime } from '../src/utils/vn-time';

/**
 * CLS-08: danh sách lớn chia trang.
 * - Không gửi `page`: trả mảng như trước, tham số mới bị bỏ qua.
 * - Có `page`: {items,total,page,limit}, đúng tập bản ghi người đó vẫn thấy khi không chia trang.
 */
describe('Phân trang danh sách (CLS-08, e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const tokens: Record<string, string> = {};

  type Row = Record<string, any> & { _id: string };
  type Params = Record<string, string | number>;

  const PASSWORD = 'Test123!';
  const oid = (n: number) =>
    new Types.ObjectId(n.toString(16).padStart(24, '0'));
  const id = (n: number) => oid(n).toHexString();
  /** Nhiều bản ghi cùng giờ tạo: khoá sắp xếp phụ phải giữ được thứ tự giữa các trang. */
  const SAME_TIME = new Date('2026-05-01T02:00:00Z');
  const stamps = { createdAt: SAME_TIME, updatedAt: SAME_TIME };
  const at = (dateKey: string, time: string) => vnDateTime(dateKey, time);

  const BRANCH = { q1: 0xb1, dongDa: 0xb2, thuDuc: 0xb3 };
  const USER = {
    admin: 0xa1,
    teacherA: 0xa2,
    teacherB: 0xa3,
    student1: 0xa4,
    student2: 0xa5,
    student3: 0xa6,
    parent1: 0xa7,
    parent2: 0xa8,
    parentNone: 0xa9,
    archived: 0xaa,
    locked: 0xab,
  };
  type Who = keyof typeof USER;
  const CLASS = {
    a1: 0xc1,
    a2: 0xc2,
    b1: 0xc3,
    legacy: 0xc4,
    old: 0xc5,
    empty: 0xc6,
  };

  const get = (who: Who | null, path: string, params: Params = {}) => {
    const req = request(app.getHttpServer()).get(path).query(params);
    return who ? req.set('Authorization', `Bearer ${tokens[who]}`) : req;
  };
  const idsOf = (rows: Row[]) => rows.map((r) => r._id);
  const list = async (who: Who | null, path: string, params: Params = {}) => {
    const { body } = await get(who, path, params).expect(200);
    expect(Array.isArray(body)).toBe(true);
    return body as Row[];
  };
  const page = async (who: Who | null, path: string, params: Params = {}) => {
    const { body } = await get(who, path, { page: 1, ...params }).expect(200);
    expect(Object.keys(body).sort()).toEqual([
      'items',
      // Lọc học sinh thì kèm số em theo trạng thái học tập (ACC-06).
      ...(path === '/users' && params.role === 'student'
        ? ['learningStatusCounts']
        : []),
      'limit',
      'page',
      'total',
    ]);
    return body as { items: Row[]; total: number; page: number; limit: number };
  };
  /** Đi hết các trang, mỗi trang 2 bản ghi. */
  const walk = async (who: Who | null, path: string, params: Params = {}) => {
    const rows: Row[] = [];
    for (let n = 1; ; n++) {
      const body = await page(who, path, { ...params, page: n, limit: 2 });
      expect(body).toMatchObject({ page: n, limit: 2 });
      rows.push(...body.items);
      if (n * 2 >= body.total) {
        expect(rows).toHaveLength(body.total);
        return rows;
      }
      expect(body.items).toHaveLength(2);
    }
  };

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.JWT_EXPIRES_IN = '15m';
    process.env.REFRESH_EXPIRES_IN = '7d';
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();

    const insert = (model: string, docs: Record<string, unknown>[]) =>
      app.get<Model<unknown>>(getModelToken(model)).insertMany(
        docs.map((d) => ({ ...stamps, ...d })),
        { timestamps: false } as Record<string, unknown>,
      );

    await insert('Branch', [
      { _id: oid(BRANCH.q1), name: 'Cơ sở Quận 1', address: '12 Lê Lợi' },
      { _id: oid(BRANCH.dongDa), name: 'Đống Đa', address: '5 Tây Sơn' },
      {
        _id: oid(BRANCH.thuDuc),
        name: 'Thủ Đức (A+B)',
        address: '9 Võ Văn Ngân',
      },
    ]);

    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    const user = (key: Who, name: string, role: string, extra = {}) => ({
      _id: oid(USER[key]),
      name,
      email: `${key.toLowerCase()}@page-test.com`,
      role,
      status: 'active',
      passwordHash,
      ...extra,
    });
    await insert('User', [
      user('admin', 'Quản trị', 'admin'),
      user('teacherA', 'Nguyễn Văn Ánh', 'teacher', {
        subjects: ['Toán'],
        branchId: id(BRANCH.q1),
        teacherCode: 'GV001',
      }),
      user('teacherB', 'Trần Bình', 'teacher', { subjects: ['Văn'] }),
      user('student1', 'NGUYỄN THỊ EM', 'student', {
        branchId: id(BRANCH.q1),
        studentCode: 'HS001',
        phone: '0901000001',
        hasScholarship: true,
        scholarshipType: 'orphan',
      }),
      user('student2', 'Đặng Dũng', 'student', { studentCode: 'HS002' }),
      user('student3', 'Dung (lớp A+B) .*', 'student', {
        branchId: id(BRANCH.q1),
      }),
      user('parent1', 'Phụ huynh Một', 'parent', {
        childrenIds: [id(USER.student1), id(USER.student2)],
      }),
      user('parent2', 'Phụ huynh Hai', 'parent', {
        childEmail: 'student2@page-test.com',
      }),
      user('parentNone', 'Phụ huynh Ba', 'parent'),
      user('archived', 'Nguyễn Lưu Trữ', 'student', {
        archivedAt: SAME_TIME,
        status: 'locked',
      }),
      user('locked', 'Bị Khoá', 'student', { status: 'locked' }),
    ]);

    // Tài khoản cũ chưa có trường học bổng.
    await app
      .get<Model<unknown>>(getModelToken('User'))
      .collection.updateOne(
        { _id: oid(USER.student3) },
        { $unset: { hasScholarship: '' } },
      );

    const cls = (n: number, name: string, extra: Record<string, unknown>) => ({
      _id: oid(n),
      name,
      ...extra,
    });
    await insert('ClassEntity', [
      cls(CLASS.a1, 'Toán 9A', {
        subject: 'Toán',
        teacherId: oid(USER.teacherA),
        branchId: oid(BRANCH.q1),
        // 0xdead: tài khoản đã xoá mà id còn trong lớp.
        studentIds: [oid(USER.student1), oid(USER.student2), oid(0xdead)],
      }),
      cls(CLASS.a2, 'Toán 10 (A+B)', {
        subject: 'Toán',
        teacherId: oid(USER.teacherA),
        branchId: oid(BRANCH.dongDa),
        studentIds: [oid(USER.student1), oid(USER.student3)],
        status: 'inactive',
      }),
      cls(CLASS.b1, 'Ngữ văn 9', {
        subject: 'Văn',
        teacherId: oid(USER.teacherB),
        branchId: oid(BRANCH.q1),
        studentIds: [
          oid(USER.student1),
          oid(USER.student2),
          oid(USER.archived),
        ],
      }),
      cls(CLASS.old, 'Toán cũ', {
        teacherId: oid(USER.teacherA),
        studentIds: [oid(USER.student1)],
        archivedAt: SAME_TIME,
      }),
      cls(CLASS.empty, 'Lớp chưa có ai', {}),
    ]);
    // Dữ liệu cũ: id lưu dạng chuỗi, thiếu các trường thêm sau.
    await app
      .get<Model<unknown>>(getModelToken('ClassEntity'))
      .collection.insertOne({
        _id: oid(CLASS.legacy),
        name: 'Lớp dữ liệu cũ',
        teacherId: id(USER.teacherB),
        studentIds: [id(USER.student2)],
        status: 'active',
      } as Record<string, unknown>);

    const today = vnDateKey(new Date());
    const session = (
      n: number,
      classId: number | null,
      startTime: Date,
      extra: Record<string, unknown> = {},
    ) => ({
      _id: oid(n),
      ...(classId ? { classId: oid(classId) } : {}),
      startTime,
      endTime: new Date(startTime.getTime() + 90 * 60_000),
      type: 'makeup',
      status: 'approved',
      ...extra,
    });
    const DAY = '2026-03-10';
    await insert('Session', [
      // Cùng giờ bắt đầu ở nhiều lớp.
      session(0x101, CLASS.a1, at(DAY, '18:00'), { room: 'P.101' }),
      session(0x102, CLASS.a2, at(DAY, '18:00')),
      session(0x103, CLASS.b1, at(DAY, '18:00')),
      session(0x104, CLASS.a1, at(DAY, '18:00'), { title: 'Ôn thi giữa kỳ' }),
      session(0x105, CLASS.legacy, at(DAY, '18:00')),
      // GV A dạy thay lớp của GV B; buổi không gắn lớp của GV A.
      session(0x106, CLASS.b1, at(DAY, '07:00'), {
        teacherId: oid(USER.teacherA),
      }),
      session(0x107, null, at(DAY, '06:59'), { teacherId: oid(USER.teacherA) }),
      session(0x108, CLASS.a1, at('2026-03-11', '00:00')),
      session(0x109, CLASS.a1, at(DAY, '20:00'), { archivedAt: SAME_TIME }),
      // Quanh khoảng 30 ngày mặc định của admin.
      session(0x111, CLASS.empty, at(addDaysToDateKey(today, -1), '23:59')),
      session(0x112, CLASS.empty, at(today, '00:00')),
      session(0x113, CLASS.empty, at(addDaysToDateKey(today, 29), '23:59')),
      session(0x114, CLASS.empty, at(addDaysToDateKey(today, 30), '00:00')),
    ]);

    const incident = (
      n: number,
      who: Who,
      extra: Record<string, unknown> = {},
    ) => ({
      _id: oid(n),
      reporterId: oid(USER[who]),
      reporterName: `Người báo ${who}`,
      reporterEmail: `${who.toLowerCase()}@page-test.com`,
      reporterRole: 'student',
      type: 'other',
      description: 'Không mở được bài',
      ...extra,
    });
    await insert('Incident', [
      incident(0x201, 'student1'),
      incident(0x202, 'student1', {
        status: 'resolved',
        resolvedBy: oid(USER.admin),
      }),
      incident(0x203, 'student2', { type: 'login_issue' }),
      incident(0x204, 'parent1', { description: 'Lỗi 100% khi đăng nhập' }),
      incident(0x205, 'teacherA', {
        createdAt: new Date('2026-06-01T00:00:00Z'),
      }),
    ]);

    const payment = (n: number, studentId: Who, paidBy: Who, extra = {}) => ({
      _id: oid(n),
      requestIds: [oid(0x999)],
      studentId: oid(USER[studentId]),
      paidBy: oid(USER[paidBy]),
      amount: 500_000,
      method: 'CASH',
      status: 'success',
      vnpTxnRef: `ref-${n}`,
      subjectName: 'Toán',
      ...extra,
    });
    await insert('Payment', [
      payment(0x301, 'student1', 'student1'),
      payment(0x302, 'student1', 'parent1'),
      payment(0x303, 'student2', 'parent2', { subjectName: 'Ngữ văn' }),
      payment(0x304, 'student3', 'parent1'),
      payment(0x305, 'student3', 'student3'),
    ]);

    const fee = (n: number, classId: number, title: string, extra = {}) => ({
      _id: oid(n),
      classId: oid(classId),
      title,
      className: 'Toán 9A',
      classSubject: 'Toán',
      amount: 500_000,
      createdBy: oid(USER.admin),
      ...extra,
    });
    await insert('ClassPaymentRequest', [
      fee(0x401, CLASS.a1, 'Học phí tháng 1', {
        financialSnapshot: {
          riskLevel: 'green',
          overdueDebtAmount: 0,
          snapshotAt: SAME_TIME,
        },
      }),
      fee(0x402, CLASS.a2, 'Học phí tháng 2', { className: 'Toán 10 (A+B)' }),
      fee(0x403, CLASS.b1, 'Học phí tháng 2', { status: 'pending_exception' }),
      fee(0x404, CLASS.a1, 'Khoản đã huỷ', {
        status: 'cancelled',
        cancelledBy: oid(USER.admin),
      }),
    ]);
    // Nợ quá hạn của khoản 0x401: số nợ được tính lúc đọc, không lấy số đã lưu.
    await insert('StudentPaymentRequest', [
      {
        _id: oid(0x501),
        classPaymentRequestId: oid(0x401),
        studentId: oid(USER.student1),
        classId: oid(CLASS.a1),
        title: 'Học phí tháng 1',
        className: 'Toán 9A',
        studentName: 'NGUYỄN THỊ EM',
        baseAmount: 500_000,
        finalAmount: 500_000,
        status: 'pending',
        dueDate: new Date('2026-01-31T00:00:00Z'),
      },
    ]);

    for (const who of Object.keys(USER) as Who[]) {
      if (who === 'archived' || who === 'locked') continue;
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: `${who.toLowerCase()}@page-test.com`,
          password: PASSWORD,
        })
        .expect(201);
      tokens[who] = res.body.accessToken;
    }
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  const ALL_DAYS = { from: '2020-01-01', to: '2099-12-31' };
  const LISTS: Array<
    [who: Who | null, path: string, params?: Params, onlyPaged?: Params]
  > = [
    ['admin', '/users'],
    ['admin', '/users', { role: 'student' }],
    ['admin', '/users', { role: 'student', branchId: id(BRANCH.q1) }],
    ['admin', '/users', { status: 'locked' }],
    ['admin', '/users', { subject: 'Toán' }],
    ['admin', '/users', { includeArchived: 'true' }],
    ['admin', '/users', { archivedOnly: 'true' }],

    ['admin', '/classes'],
    ['admin', '/classes', { includeArchived: 'true' }],
    ['admin', '/classes', { archivedOnly: 'true' }],
    ['admin', '/classes', { studentId: id(USER.student1) }],
    [
      'admin',
      '/classes',
      { studentId: id(USER.student1), includeArchived: 'true' },
    ],
    ['teacherA', '/classes'],
    ['teacherA', '/classes', { includeArchived: 'true' }],
    ['teacherA', '/classes', { studentId: id(USER.student1) }],
    ['teacherB', '/classes'],
    ['student1', '/classes'],
    ['student2', '/classes'],
    ['student3', '/classes', { studentId: id(USER.student3) }],
    ['parent1', '/classes'],
    ['parent1', '/classes', { studentId: id(USER.student2) }],
    ['parent2', '/classes', { studentId: id(USER.student2) }],

    ['admin', '/sessions', {}, ALL_DAYS],
    ['admin', '/sessions', { includeArchived: 'true' }, ALL_DAYS],
    ['admin', '/sessions', { archivedOnly: 'true' }, ALL_DAYS],
    ['admin', '/sessions', { classId: id(CLASS.a1) }],
    ['admin', '/sessions', { classId: id(CLASS.a1), includeArchived: 'true' }],
    ['admin', '/sessions', { studentId: id(USER.student1) }],
    ['teacherA', '/sessions'],
    ['teacherA', '/sessions', { includeArchived: 'true' }],
    ['teacherA', '/sessions', { classId: id(CLASS.a1) }],
    ['teacherA', '/sessions', { studentId: id(USER.student1) }],
    ['teacherB', '/sessions'],
    ['student1', '/sessions'],
    ['student2', '/sessions'],
    ['student1', '/sessions', { classId: id(CLASS.b1) }],
    ['parent1', '/sessions'],
    ['parent1', '/sessions', { studentId: id(USER.student2) }],
    ['parent2', '/sessions'],
    ['parentNone', '/sessions'],

    [null, '/branches'],
    ['admin', '/branches'],

    ['admin', '/incidents'],
    ['admin', '/incidents', { status: 'pending' }],
    ['admin', '/incidents', { type: 'login_issue' }],
    ['admin', '/incidents', { reporterId: id(USER.student1) }],

    ['student1', '/payments/my'],
    ['student2', '/payments/my'],
    ['parent1', '/payments/my'],
    ['parent2', '/payments/my'],
    ['parentNone', '/payments/my'],

    ['admin', '/payment-requests/class'],
    ['admin', '/payment-requests/class', { includeCancelled: 'true' }],
    ['admin', '/payment-requests/class', { classId: id(CLASS.a1) }],
  ];

  describe('Chia trang và không chia trang ra cùng một tập', () => {
    it.each(LISTS)(
      '%s %s %j',
      async (who, path, params = {}, onlyPaged = {}) => {
        const before = await list(who, path, params);
        const rows = await walk(who, path, { ...params, ...onlyPaged });
        expect(new Set(idsOf(rows)).size).toBe(rows.length);
        expect(idsOf(rows).sort()).toEqual(idsOf(before).sort());

        const byId = new Map(before.map((r) => [r._id, r]));
        for (const row of rows) {
          const { studentIds, ...rest } = byId.get(row._id)!;
          expect(row).toEqual(
            path === '/classes'
              ? { ...rest, studentCount: studentIds.length }
              : byId.get(row._id),
          );
        }
      },
    );

    it('Tập so sánh ở trên không rỗng và khác nhau theo người xem', async () => {
      const count = async (who: Who, path: string, params: Params = {}) =>
        (await page(who, path, params)).total;
      expect(await count('admin', '/users')).toBe(10);
      expect(await count('admin', '/classes')).toBe(5);
      expect(await count('teacherA', '/classes')).toBe(2);
      expect(await count('teacherB', '/classes')).toBe(2);
      expect(await count('student1', '/classes')).toBe(3);
      // GV chỉ thấy lớp mình dạy của học sinh đó, admin và phụ huynh thấy hết.
      const student1 = { studentId: id(USER.student1) };
      expect(await count('teacherA', '/classes', student1)).toBe(2);
      expect(await count('teacherA', '/sessions', student1)).toBe(4);
      expect(await count('admin', '/classes', student1)).toBe(3);
      expect(await count('parent1', '/classes', student1)).toBe(3);
      expect(await count('admin', '/sessions', ALL_DAYS)).toBe(12);
      expect(await count('teacherA', '/sessions')).toBe(6);
      expect(await count('student1', '/sessions')).toBe(6);
      expect(await count('student2', '/sessions')).toBe(6);
      expect(await count('parent2', '/sessions')).toBe(6);
      expect(await count('parentNone', '/sessions')).toBe(0);
      expect(await count('parent1', '/payments/my')).toBe(4);
      expect(await count('student1', '/payments/my')).toBe(2);
    });
  });

  describe('Không gửi page: như trước', () => {
    const PATHS: Array<[Who, string]> = [
      ['admin', '/users'],
      ['admin', '/classes'],
      ['admin', '/sessions'],
      ['admin', '/branches'],
      ['admin', '/incidents'],
      ['student1', '/payments/my'],
      ['admin', '/payment-requests/class'],
    ];

    it.each(PATHS)(
      '%s %s: bỏ qua limit, q, sort và tham số lạ',
      async (who, path) => {
        const plain = await get(who, path).expect(200);
        expect(plain.headers['x-deprecated-unpaged']).toBe('true');
        const extra = await get(who, path, {
          limit: 1,
          q: 'khong-co-gi',
          sort: 'linh-tinh',
          from: 'abc',
          la: 'x',
        }).expect(200);
        expect(extra.body).toEqual(plain.body);
        // Ô page để trống coi như không gửi.
        const blank = await get(who, path, { page: '' }).expect(200);
        expect(blank.body).toEqual(plain.body);
      },
    );

    it('GET /classes vẫn kèm học sinh; HS không thấy email', async () => {
      const [forAdmin] = (await list('admin', '/classes')).filter(
        (c) => c._id === id(CLASS.a1),
      );
      expect(forAdmin.studentIds.map((s: Row) => s.email)).toEqual([
        'student1@page-test.com',
        'student2@page-test.com',
      ]);
      expect(forAdmin).not.toHaveProperty('studentCount');
      const [forStudent] = (await list('student1', '/classes')).filter(
        (c) => c._id === id(CLASS.a1),
      );
      expect(forStudent.studentIds[0]).not.toHaveProperty('email');
      expect(forStudent.teacherId).not.toHaveProperty('email');
    });
  });

  describe('Quyền khi có page giống khi không có', () => {
    it.each<[Who | null, string, Params, number]>([
      [null, '/users', {}, 401],
      ['teacherA', '/users', {}, 403],
      ['student1', '/users', {}, 403],
      ['parent1', '/incidents', {}, 403],
      ['teacherA', '/payment-requests/class', {}, 403],
      ['admin', '/payments/my', {}, 403],
      [null, '/classes', {}, 401],
      ['student1', '/classes', { studentId: id(USER.student2) }, 404],
      ['parent2', '/classes', { studentId: id(USER.student1) }, 404],
      ['admin', '/classes', { studentId: 'abc' }, 404],
      ['student3', '/sessions', { classId: id(CLASS.b1) }, 404],
      ['parent2', '/sessions', { studentId: id(USER.student1) }, 404],
      ['teacherB', '/sessions', { classId: id(CLASS.a1) }, 404],
      ['teacherA', '/sessions', { classId: 'abc' }, 404],
    ])('%s %s %j: %i', async (who, path, params, status) => {
      await get(who, path, params).expect(status);
      await get(who, path, { ...params, page: 1 }).expect(status);
    });

    it('Bộ lọc và ô tìm chỉ thu hẹp, không mở thêm lớp người khác', async () => {
      const wide = { includeArchived: 'true', archivedOnly: 'true' };
      const mine = idsOf((await page('student3', '/classes', wide)).items);
      expect(mine).toEqual([id(CLASS.a2)]);
      const others = { teacherId: id(USER.teacherB) };
      expect((await page('student3', '/classes', others)).total).toBe(0);
      expect((await page('student3', '/classes', { q: 'Ngữ văn' })).total).toBe(
        0,
      );
      expect(
        (await page('student3', '/sessions', { q: 'Ngữ văn' })).total,
      ).toBe(0);
    });

    it('Không tìm được lớp bằng email giáo viên', async () => {
      const q = 'teachera@page-test.com';
      expect((await page('student1', '/classes', { q })).total).toBe(0);
      expect((await page('admin', '/classes', { q })).total).toBe(0);
    });

    it('Không trả passwordHash, không trả danh sách học sinh', async () => {
      const users = await page('admin', '/users');
      expect(JSON.stringify(users)).not.toContain('passwordHash');
      const classes = await page('student1', '/classes');
      expect(JSON.stringify(classes)).not.toContain('studentIds');
      expect(JSON.stringify(classes)).not.toContain('@page-test.com');
    });
  });

  describe('Tham số trang', () => {
    it('Mặc định trang 50; ngoài trang cuối thì rỗng nhưng vẫn đúng tổng', async () => {
      const res = await get('admin', '/users', { page: 1 }).expect(200);
      expect(res.body).toMatchObject({ page: 1, limit: 50, total: 10 });
      expect(res.headers).not.toHaveProperty('x-deprecated-unpaged');
      expect(await page('admin', '/users', { page: 9 })).toEqual({
        items: [],
        total: 10,
        page: 9,
        limit: 50,
      });
      expect((await page('admin', '/users', { limit: 200 })).limit).toBe(200);
    });

    it.each<Params>([
      { page: 0 },
      { page: -1 },
      { page: '1.5' },
      { page: 'abc' },
      { page: 100_001 },
      { page: 1, limit: 0 },
      { page: 1, limit: 201 },
      { page: 1, limit: '' },
      { page: 1, sort: 'passwordHash' },
      { page: 1, sort: '--name' },
      { page: 1, q: 'a'.repeat(101) },
      { page: 1, role: 'boss' },
      { page: 1, search: 'gõ nhầm tên tham số' },
    ])('400 VALIDATION_FAILED: %j', async (params) => {
      const res = await get('admin', '/users', params).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });

    it('Tham số gửi hai lần: 400', async () => {
      for (const query of [
        'page=1&page=2',
        'page=1&q=a&q=b',
        'page=1&sort=name&sort=-name',
      ]) {
        await get('admin', `/users?${query}`).expect(400);
      }
    });

    it('Bộ lọc để trống coi như không gửi', async () => {
      const blank = {
        role: '',
        status: '',
        branchId: '',
        scholarshipType: '',
        q: ' ',
      };
      expect((await page('admin', '/users', blank)).total).toBe(10);
      const noClass = {
        branchId: '',
        teacherId: '',
        status: '',
        studentId: '',
      };
      expect((await page('admin', '/classes', noClass)).total).toBe(5);
      expect(
        (
          await page('admin', '/sessions', {
            classId: '',
            studentId: '',
            ...ALL_DAYS,
          })
        ).total,
      ).toBe(12);
    });
  });

  describe('Sắp xếp', () => {
    it('Theo tên đúng thứ tự tiếng Việt, đảo chiều được', async () => {
      const names = async (sort: string) =>
        (await walk('admin', '/users', { sort, role: 'student' })).map(
          (u) => u.name,
        );
      const asc = await names('name');
      expect(asc).toEqual([
        'Bị Khoá',
        'Dung (lớp A+B) .*',
        'Đặng Dũng',
        'NGUYỄN THỊ EM',
      ]);
      expect(await names('-name')).toEqual([...asc].reverse());
    });

    it('Mặc định: buổi học sớm trước, sự cố mới trước, cơ sở theo tên', async () => {
      const starts = (await walk('admin', '/sessions', ALL_DAYS)).map(
        (s) => s.startTime,
      );
      expect(starts).toEqual([...starts].sort());
      const desc = await walk('admin', '/sessions', {
        ...ALL_DAYS,
        sort: '-startTime',
      });
      expect(desc.map((s) => s.startTime)).toEqual([...starts].reverse());
      expect((await page('admin', '/incidents')).items[0]._id).toBe(id(0x205));
      expect((await page(null, '/branches')).items.map((b) => b.name)).toEqual([
        'Cơ sở Quận 1',
        'Đống Đa',
        'Thủ Đức (A+B)',
      ]);
    });
  });

  describe('Tìm kiếm', () => {
    const names = async (path: string, q: string, params: Params = {}) =>
      (await page('admin', path, { q, sort: 'name', ...params })).items.map(
        (r) => r.name,
      );

    it.each([
      ['nguyen', ['NGUYỄN THỊ EM', 'Nguyễn Văn Ánh']],
      ['Nguyễn', ['NGUYỄN THỊ EM', 'Nguyễn Văn Ánh']],
      ['  nguyễn   văn ', ['Nguyễn Văn Ánh']],
      ['dang dung', ['Đặng Dũng']],
      ['ĐẶNG', ['Đặng Dũng']],
      // Gõ có dấu thì chỉ khớp đúng dấu đó.
      ['đ', ['Đặng Dũng']],
      ['nguyên', []],
      ['hs001', ['NGUYỄN THỊ EM']],
      ['gv001', ['Nguyễn Văn Ánh']],
      ['0901', ['NGUYỄN THỊ EM']],
      ['STUDENT2@', ['Đặng Dũng']],
    ])('/users q=%j', async (q, expected) => {
      expect(await names('/users', q)).toEqual(expected);
    });

    it('Ký tự đặc biệt chỉ là chữ thường', async () => {
      expect(await names('/users', '.*')).toEqual(['Dung (lớp A+B) .*']);
      expect(await names('/users', '(lop a+b)')).toEqual(['Dung (lớp A+B) .*']);
      expect(await names('/users', 'student.@')).toEqual([]);
      for (const q of ['[', '\\', '\\d', '$', '^', '|', 'a{2}', '?']) {
        expect(await names('/users', q)).toEqual([]);
      }
      expect(await names('/branches', '(a+b)')).toEqual(['Thủ Đức (A+B)']);
      expect((await page('admin', '/incidents', { q: '100%' })).total).toBe(1);
    });

    it('Dấu gõ kiểu tổ hợp (NFD) vẫn tìm được', async () => {
      expect(await names('/users', 'Nguyễn Văn'.normalize('NFD'))).toEqual([
        'Nguyễn Văn Ánh',
      ]);
    });

    it('/classes: tên lớp, môn, giáo viên, cơ sở, kết hợp bộ lọc', async () => {
      expect(await names('/classes', '(a+b)')).toEqual(['Toán 10 (A+B)']);
      expect(await names('/classes', 'van')).toEqual([
        'Ngữ văn 9',
        'Toán 10 (A+B)',
        'Toán 9A',
      ]);
      expect(await names('/classes', 'dong da')).toEqual(['Toán 10 (A+B)']);
      const teacherB = { teacherId: id(USER.teacherB) };
      expect(await names('/classes', 'van', teacherB)).toEqual(['Ngữ văn 9']);
      const q1 = { branchId: id(BRANCH.q1) };
      expect(await names('/classes', '', q1)).toEqual(['Ngữ văn 9', 'Toán 9A']);
      expect(await names('/classes', '', { status: 'inactive' })).toEqual([
        'Toán 10 (A+B)',
      ]);
      await get('admin', '/classes', { page: 1, branchId: 'abc' }).expect(400);
    });

    it('/sessions: tên lớp, tiêu đề, phòng', async () => {
      const found = async (q: string) =>
        idsOf(
          (await page('admin', '/sessions', { q, ...ALL_DAYS })).items,
        ).sort();
      expect(await found('ngu van')).toEqual([id(0x103), id(0x106)]);
      expect(await found('on thi')).toEqual([id(0x104)]);
      expect(await found('p.101')).toEqual([id(0x101)]);
    });

    it('/payments/my, /payment-requests/class', async () => {
      const mine = await page('parent1', '/payments/my', { q: 'ngu van' });
      expect(idsOf(mine.items)).toEqual([id(0x303)]);
      const fees = async (q: string) =>
        idsOf(
          (await page('admin', '/payment-requests/class', { q })).items,
        ).sort();
      expect(await fees('hoc phi thang 2')).toEqual([id(0x402), id(0x403)]);
      expect(await fees('(A+B)')).toEqual([id(0x402)]);
      expect(await fees('đã huỷ')).toEqual([]);
    });

    it('/users: lọc học bổng', async () => {
      const students = async (params: Params) =>
        (await page('admin', '/users', { role: 'student', ...params })).total;
      expect(await students({ hasScholarship: 'true' })).toBe(1);
      expect(await students({ hasScholarship: 'false' })).toBe(3);
      expect(await students({ scholarshipType: 'orphan' })).toBe(1);
      expect(await students({ scholarshipType: 'poor_family' })).toBe(0);
    });
  });

  it('Khoản thu theo trang: nợ quá hạn vẫn tính lúc đọc', async () => {
    const { items } = await page('admin', '/payment-requests/class', {
      classId: id(CLASS.a1),
    });
    expect(items[0].financialSnapshot).toMatchObject({
      overdueDebtAmount: 500_000,
      riskLevel: 'yellow',
    });
  });

  describe('Khoảng ngày ở /sessions', () => {
    const found = async (who: Who, params: Params) =>
      idsOf((await page(who, '/sessions', params)).items);

    it('Admin xem cả trung tâm mà không gửi ngày: 30 ngày kể từ hôm nay', async () => {
      expect(await found('admin', {})).toEqual([id(0x112), id(0x113)]);
      const today = vnDateKey(new Date());
      expect(await found('admin', { from: today })).toEqual([
        id(0x112),
        id(0x113),
      ]);
      const to = addDaysToDateKey(today, 29);
      expect(await found('admin', { to })).toEqual([id(0x112), id(0x113)]);
      expect(
        await found('admin', { from: addDaysToDateKey(today, 1) }),
      ).toEqual([id(0x113), id(0x114)]);
    });

    it('Xem theo lớp, theo học sinh hoặc vai trò khác: không tự giới hạn ngày', async () => {
      expect(await found('admin', { classId: id(CLASS.empty) })).toHaveLength(
        4,
      );
      expect(await found('admin', { studentId: id(USER.student3) })).toEqual([
        id(0x102),
      ]);
      expect(await found('student3', {})).toEqual([id(0x102)]);
    });

    it('from, to theo ngày Việt Nam, tính trọn hai đầu', async () => {
      const day = { from: '2026-03-10', to: '2026-03-10' };
      expect((await found('admin', day)).sort()).toEqual(
        [0x101, 0x102, 0x103, 0x104, 0x105, 0x106, 0x107].map(id),
      );
      expect(await found('student3', { from: '2026-03-11' })).toEqual([]);
      expect(await found('teacherA', { from: '2026-03-11' })).toEqual([
        id(0x108),
      ]);
    });

    it('Ngày sai: 400', async () => {
      const wrong: Params[] = [
        { from: '10/03/2026' },
        { from: '2026-02-30' },
        { to: '2026-13-01' },
        { from: '2026-03-11', to: '2026-03-10' },
      ];
      for (const params of wrong) {
        await get('admin', '/sessions', { page: 1, ...params }).expect(400);
        await get('student1', '/sessions', { page: 1, ...params }).expect(400);
      }
    });
  });

  it('db:indexes tạo đủ index của danh sách', async () => {
    const connection: Connection = await openIndexConnection(
      mongo.getUri('cls08-index'),
    );
    try {
      const missing = (
        await syncIndexes(connection, { checkOnly: true })
      ).flatMap((r) => r.missingBefore.map((key) => `${r.modelName} ${key}`));
      expect(missing).toEqual(
        expect.arrayContaining([
          'User {"role":1,"branchId":1}',
          'ClassEntity {"teacherId":1}',
          'ClassEntity {"branchId":1,"status":1}',
          'Session {"teacherId":1,"startTime":1}',
        ]),
      );
      await syncIndexes(connection, { checkOnly: false });
      const after = await syncIndexes(connection, { checkOnly: true });
      expect(after.flatMap((r) => r.missingBefore)).toEqual([]);
    } finally {
      await connection.close();
    }
  });
});
