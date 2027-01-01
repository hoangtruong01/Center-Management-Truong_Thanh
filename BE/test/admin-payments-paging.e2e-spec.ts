import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import * as ExcelJS from 'exceljs';
import { AppModule } from '../src/app.module';
import { AppValidationPipe } from '../src/common/validation';
import { RevenueService } from '../src/finance/revenue.service';
import { addDaysToDateKey, vnDateKey, vnDateTime } from '../src/utils/vn-time';

/**
 * CLS-08, trang học phí của admin.
 * - GET /payment-requests/class/summary: bằng đúng con số web tự cộng từ danh sách đầy đủ;
 *   riêng số đã thu gồm cả tiền đã nhận của khoản thu đã huỷ.
 * - GET /payments/admin/all?page: lọc theo cơ sở ra cùng tiền với báo cáo doanh thu.
 */
describe('Trang học phí của admin (CLS-08, e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let revenue: RevenueService;
  const tokens: Record<string, string> = {};

  type Row = Record<string, any> & { _id: string };
  type Params = Record<string, string | number>;

  const PASSWORD = 'Test123!';
  const oid = (n: number) =>
    new Types.ObjectId(n.toString(16).padStart(24, '0'));
  const id = (n: number) => oid(n).toHexString();

  const BRANCH = { q1: 0xb1, dongDa: 0xb2, empty: 0xb3 };
  const USER = {
    admin: 0xa1,
    teacher: 0xa2,
    parent: 0xa3,
    inQ1: 0xa4,
    inDongDa: 0xa5,
    noBranch: 0xa6,
    legacy: 0xa7,
  };
  const CLASS = {
    q1: 0xc1,
    q1Archived: 0xc2,
    q1Legacy: 0xc3,
    dongDa: 0xc4,
    noBranch: 0xc5,
    deleted: 0xdead,
  };

  const get = (who: string | null, path: string, params: Params = {}) => {
    const req = request(app.getHttpServer()).get(path).query(params);
    return who ? req.set('Authorization', `Bearer ${tokens[who]}`) : req;
  };
  const read = async <T>(path: string, params: Params = {}) =>
    (await get('admin', path, params).expect(200)).body as T;
  const page = (path: string, params: Params = {}) =>
    read<{ items: Row[]; total: number }>(path, {
      page: 1,
      limit: 200,
      ...params,
    });
  const idsOf = (rows: Row[]) => rows.map((r) => r._id);

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();
    revenue = app.get(RevenueService);

    const model = (name: string) =>
      app.get<Model<unknown>>(getModelToken(name));
    const createdAt = new Date('2026-05-01T02:00:00Z');
    const insert = (name: string, docs: Record<string, unknown>[]) =>
      model(name).insertMany(
        docs.map((d) => ({ createdAt, updatedAt: createdAt, ...d })),
        { timestamps: false } as Record<string, unknown>,
      );
    /** Dữ liệu cũ: ghi thẳng, không qua schema. */
    const insertRaw = (name: string, doc: Record<string, unknown>) =>
      model(name).collection.insertOne({ createdAt, ...doc });

    await insert('Branch', [
      { _id: oid(BRANCH.q1), name: 'Quận 1', address: 'A' },
      { _id: oid(BRANCH.dongDa), name: 'Đống Đa', address: 'B' },
      { _id: oid(BRANCH.empty), name: 'Chưa mở', address: 'C' },
    ]);

    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    const user = (key: keyof typeof USER, role: string, extra = {}) => ({
      _id: oid(USER[key]),
      name: key,
      email: `${key.toLowerCase()}@fee-test.com`,
      role,
      status: 'active',
      passwordHash,
      ...extra,
    });
    await insert('User', [
      user('admin', 'admin'),
      user('teacher', 'teacher', { branchId: id(BRANCH.q1) }),
      user('parent', 'parent'),
      user('inQ1', 'student', {
        name: 'Nguyễn Thị Em',
        studentCode: 'HS001',
        branchId: id(BRANCH.q1),
      }),
      user('inDongDa', 'student', {
        name: 'Đặng Dũng',
        studentCode: 'HS002',
        branchId: id(BRANCH.dongDa),
      }),
      user('noBranch', 'student', { studentCode: 'HS003' }),
    ]);
    await insertRaw(
      'User',
      user('legacy', 'student', { branchId: oid(BRANCH.q1) }),
    );

    await insert('ClassEntity', [
      { _id: oid(CLASS.q1), name: 'Toán 9A', branchId: oid(BRANCH.q1) },
      {
        _id: oid(CLASS.q1Archived),
        name: 'Toán cũ',
        branchId: oid(BRANCH.q1),
        archivedAt: createdAt,
      },
      { _id: oid(CLASS.dongDa), name: 'Văn 9', branchId: oid(BRANCH.dongDa) },
      { _id: oid(CLASS.noBranch), name: 'Lớp chưa gán cơ sở' },
    ]);
    await insertRaw('ClassEntity', {
      _id: oid(CLASS.q1Legacy),
      name: 'Lớp dữ liệu cũ',
      branchId: id(BRANCH.q1),
      studentIds: [],
      status: 'active',
    });

    const fee = (
      n: number,
      classId: number,
      title: string,
      [totalStudents, paidCount, totalCollected]: number[],
      extra = {},
    ) => ({
      _id: oid(n),
      classId: oid(classId),
      title,
      className: 'Toán 9A',
      classSubject: 'Toán',
      amount: 500_000,
      createdBy: oid(USER.admin),
      totalStudents,
      paidCount,
      totalCollected,
      ...extra,
    });
    await insert('ClassPaymentRequest', [
      fee(0x401, CLASS.q1, 'Học phí tháng 1', [10, 4, 2_000_001]),
      fee(0x402, CLASS.q1, 'Học phí tháng 2', [10, 0, 0]),
      // Huỷ khi đã có người trả: chỉ cộng vào số đã thu.
      fee(0x403, CLASS.q1, 'Học phí tháng 3', [9, 2, 900_010], {
        status: 'cancelled',
      }),
      fee(0x404, CLASS.q1Archived, 'Học phí tháng 1', [5, 5, 2_500_100]),
      fee(0x405, CLASS.dongDa, 'Học phí tháng 1', [8, 1, 401_000], {
        className: 'Văn 9',
        classSubject: 'Văn',
        status: 'pending_exception',
      }),
      fee(0x406, CLASS.noBranch, 'Sách giáo khoa', [3, 1, 510_000]),
      fee(0x407, CLASS.deleted, 'Học phí tháng 1', [2, 1, 600_000]),
    ]);
    // Khoản cũ chưa có các trường đếm.
    await insertRaw('ClassPaymentRequest', {
      _id: oid(0x408),
      classId: oid(CLASS.q1Legacy),
      title: 'Khoản thu cũ',
      amount: 500_000,
      status: 'active',
    });

    // Nợ quá hạn: đã qua hết ngày đến hạn theo giờ Việt Nam. Không khoản nào có financialSnapshot.
    const today = vnDateKey(new Date());
    const yesterday = vnDateTime(addDaysToDateKey(today, -1), '23:59');
    const debt = (
      n: number,
      requestId: number,
      classId: number,
      finalAmount: number,
      extra: Record<string, unknown> = {},
    ) => ({
      _id: oid(n),
      classPaymentRequestId: oid(requestId),
      classId: oid(classId),
      studentId: oid(USER.inQ1),
      studentName: 'Nguyễn Thị Em',
      className: 'Toán 9A',
      title: 'Học phí',
      baseAmount: 500_000,
      finalAmount,
      dueDate: yesterday,
      status: 'pending',
      ...extra,
    });
    await insert('StudentPaymentRequest', [
      debt(0x501, 0x401, CLASS.q1, 1),
      debt(0x502, 0x401, CLASS.q1, 10, { status: 'overdue' }),
      debt(0x503, 0x402, CLASS.q1, 7, { status: 'paid' }),
      debt(0x504, 0x402, CLASS.q1, 7, { status: 'cancelled' }),
      debt(0x505, 0x402, CLASS.q1, 7, { dueDate: vnDateTime(today, '00:00') }),
      debt(0x506, 0x402, CLASS.q1, 7, { dueDate: undefined }),
      // Khoản đã huỷ mà còn sót dòng của học sinh.
      debt(0x507, 0x403, CLASS.q1, 7),
      debt(0x508, 0x404, CLASS.q1Archived, 100),
      debt(0x509, 0x405, CLASS.dongDa, 1_000),
      debt(0x50a, 0x406, CLASS.noBranch, 10_000),
      debt(0x50b, 0x407, CLASS.deleted, 100_000),
      // Miễn phí hoàn toàn: không phải khoản còn nợ.
      debt(0x50c, 0x408, CLASS.q1Legacy, 0),
    ]);

    const pay = (
      n: number,
      student: number,
      branch: number | null,
      amount: number,
      extra: Record<string, unknown> = {},
    ) => ({
      _id: oid(n),
      requestIds: [oid(0x401)],
      studentId: oid(student),
      paidBy: oid(USER.parent),
      amount,
      method: 'CASH',
      status: 'success',
      vnpTxnRef: `ref-${n}`,
      ...(branch ? { branchId: oid(branch) } : {}),
      ...extra,
    });
    const day = (dateKey: string, time: string) => ({
      createdAt: vnDateTime(dateKey, time),
    });
    await insert('Payment', [
      // Học sinh đã chuyển cơ sở: tính theo cơ sở lúc trả.
      pay(0x301, USER.inDongDa, BRANCH.q1, 1),
      pay(0x302, USER.inQ1, BRANCH.dongDa, 10),
      // Giao dịch cũ thiếu mã cơ sở: tính theo học sinh.
      pay(0x303, USER.inQ1, null, 100),
      pay(0x304, USER.inQ1, null, 1_000, { branchId: null }),
      pay(0x305, USER.legacy, null, 10_000),
      pay(0x306, USER.inDongDa, null, 100_000),
      // Không xác định được cơ sở.
      pay(0x307, USER.noBranch, null, 1_000_000),
      pay(0x308, 0xdead, null, 10_000_000),
      // Có trong danh sách nhưng không phải doanh thu.
      pay(0x309, USER.inQ1, BRANCH.q1, 7, { status: 'failed' }),
      pay(0x30a, USER.inQ1, BRANCH.q1, 7, { method: 'SCHOLARSHIP' }),
      pay(0x30b, USER.inQ1, BRANCH.q1, 7, { needsReconciliation: true }),
      // Quanh ranh giới ngày Việt Nam.
      pay(0x311, USER.inQ1, null, 2, day('2026-03-09', '23:59')),
      pay(0x312, USER.inQ1, null, 20, day('2026-03-10', '00:00')),
      pay(0x313, USER.inQ1, null, 200, day('2026-03-10', '23:59')),
      pay(0x314, USER.inQ1, null, 2_000, day('2026-03-11', '00:00')),
    ]);
    await insertRaw('Payment', {
      ...pay(0x30c, USER.noBranch, null, 20_000),
      branchId: id(BRANCH.q1),
    });

    for (const who of ['admin', 'teacher', 'parent', 'inQ1']) {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: `${who.toLowerCase()}@fee-test.com`,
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

  describe('GET /payment-requests/class/summary', () => {
    const summary = (params: Params = {}) =>
      read<Record<string, number>>('/payment-requests/class/summary', params);

    /** Tính bốn thẻ từ danh sách không chia trang; số đã thu gồm cả khoản đã huỷ. */
    const webCards = async (keep: (r: Row) => boolean = () => true) => {
      const requests = await read<Row[]>('/payment-requests/class', {
        includeCancelled: 'true',
      });
      const classes = await read<Row[]>('/classes');
      const kept = requests.filter(keep);
      const counted = kept.filter((r) => r.status !== 'cancelled');
      return {
        requestCount: counted.length,
        totalCollected: kept.reduce((sum, r) => sum + r.totalCollected, 0),
        unpaidCount: counted.reduce(
          (sum, r) => sum + r.totalStudents - r.paidCount,
          0,
        ),
        classCount: classes.length,
      };
    };
    /** Phần web đang tự cộng. */
    const cards = async (params: Params = {}) => {
      const { requestCount, totalCollected, unpaidCount, classCount } =
        await summary(params);
      return { requestCount, totalCollected, unpaidCount, classCount };
    };
    const overdue = async (params: Params = {}) => {
      const { overdueRequestCount, overdueAmount } = await summary(params);
      return [overdueRequestCount, overdueAmount];
    };
    const webSearch = (typed: string) => (r: Row) => {
      const q = typed.toLowerCase();
      return (
        r.title.toLowerCase().includes(q) ||
        r.className?.toLowerCase().includes(q) ||
        r.classSubject?.toLowerCase().includes(q)
      );
    };

    it('Không lọc: bốn số bằng cách web đang tính', async () => {
      const result = await cards();
      expect(result).toEqual(await webCards());
      expect(result).toEqual({
        requestCount: 7,
        totalCollected: 6_911_111,
        unpaidCount: 26,
        classCount: 4,
      });
      // Bộ lọc để trống coi như không gửi.
      const blank = { q: '', classId: '', branchId: '' };
      expect(await summary(blank)).toEqual(await summary());
    });

    it.each(['tháng 1', 'VĂN', 'Toán 9', 'sách', 'không có'])(
      'Tìm "%s": bằng cách web đang tính',
      async (q) => {
        expect(await cards({ q })).toEqual(await webCards(webSearch(q)));
      },
    );

    it('Lọc theo lớp: bằng cách web đang tính', async () => {
      const classId = id(CLASS.q1);
      expect(await cards({ classId })).toEqual(
        await webCards((r) => r.classId?._id === classId),
      );
    });

    it('Không có khoản nào: bằng 0, số lớp vẫn đủ', async () => {
      expect(await summary({ branchId: id(BRANCH.empty) })).toEqual({
        requestCount: 0,
        totalCollected: 0,
        unpaidCount: 0,
        classCount: 4,
        overdueRequestCount: 0,
        overdueAmount: 0,
      });
    });

    it('Nợ quá hạn: không lọc thì bằng báo cáo công nợ, kể cả khoản không có snapshot', async () => {
      const report = await get('admin', '/reports/tuition-debt.xlsx')
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(report.body as unknown as ArrayBuffer);
      const cells: string[] = [];
      wb.eachSheet((ws) =>
        ws.eachRow((row) => row.eachCell((c) => cells.push(c.text))),
      );
      const [, total] = cells
        .map((t) => /Tổng nợ quá hạn: ([\d.]+)đ/.exec(t))
        .find((m) => m)!;
      expect(await overdue()).toEqual([5, 111_111]);
      expect(Number(total.replace(/\./g, ''))).toBe(111_111);
    });

    it('Nợ quá hạn theo cùng bộ lọc với các số khác', async () => {
      expect(await overdue({ branchId: id(BRANCH.q1) })).toEqual([2, 111]);
      expect(await overdue({ branchId: id(BRANCH.dongDa) })).toEqual([
        1, 1_000,
      ]);
      expect(await overdue({ classId: id(CLASS.q1) })).toEqual([1, 11]);
      expect(await overdue({ q: 'tháng 1' })).toEqual([4, 101_111]);
    });

    it('Lọc cơ sở: theo cơ sở hiện tại của lớp, gồm cả lớp đã lưu trữ', async () => {
      expect(await cards({ branchId: id(BRANCH.q1) })).toEqual({
        requestCount: 4,
        totalCollected: 5_400_111,
        unpaidCount: 16,
        classCount: 4,
      });
      expect(await cards({ branchId: id(BRANCH.dongDa) })).toEqual({
        requestCount: 1,
        totalCollected: 401_000,
        unpaidCount: 7,
        classCount: 4,
      });
    });

    it('Lọc cơ sở kết hợp lớp và ô tìm chỉ thu hẹp thêm', async () => {
      const count = async (params: Params) =>
        (await page('/payment-requests/class', params)).total;
      const branchId = id(BRANCH.q1);
      expect(await count({ branchId, classId: id(CLASS.q1) })).toBe(2);
      expect(await count({ branchId, classId: id(CLASS.dongDa) })).toBe(0);
      expect(await count({ branchId, q: 'tháng 1' })).toBe(2);
    });

    it('Danh sách theo trang lọc ra đúng những khoản được cộng', async () => {
      const filters: Params[] = [
        {},
        { q: 'tháng 1' },
        { classId: id(CLASS.q1) },
        { branchId: id(BRANCH.q1) },
        { branchId: id(BRANCH.dongDa) },
        { branchId: id(BRANCH.q1), q: 'tháng 1' },
      ];
      for (const params of filters) {
        const { items, total } = await page('/payment-requests/class', params);
        const all = await page('/payment-requests/class', {
          ...params,
          includeCancelled: 'true',
        });
        expect(items).toHaveLength(total);
        const sum = all.items.reduce((s, r) => s + r.totalCollected, 0);
        expect(await summary(params)).toMatchObject({
          requestCount: total,
          totalCollected: sum,
        });
      }
      const q1 = { branchId: id(BRANCH.q1), includeCancelled: 'true' };
      const { items } = await page('/payment-requests/class', q1);
      expect(idsOf(items).sort()).toEqual(
        [0x401, 0x402, 0x403, 0x404, 0x408].map(id),
      );
    });

    it('Danh sách không chia trang vẫn bỏ qua branchId như trước', async () => {
      const plain = await read<Row[]>('/payment-requests/class');
      const filtered = await read<Row[]>('/payment-requests/class', {
        branchId: id(BRANCH.q1),
      });
      expect(filtered).toEqual(plain);
    });

    it('Tham số sai: 400; không phải admin: 403', async () => {
      const path = '/payment-requests/class/summary';
      const wrong: Params[] = [
        { branchId: 'abc' },
        { classId: 'abc' },
        { q: 'a'.repeat(101) },
        { includeCancelled: 'true' },
      ];
      for (const params of wrong) {
        const res = await get('admin', path, params).expect(400);
        expect(res.body.code).toBe('VALIDATION_FAILED');
      }
      for (const who of ['teacher', 'parent', 'inQ1']) {
        await get(who, path).expect(403);
      }
      await get(null, path).expect(401);
      await get('admin', '/payment-requests/class', {
        page: 1,
        branchId: 'abc',
      }).expect(400);
    });
  });

  describe('GET /payments/admin/all', () => {
    const PATH = '/payments/admin/all';
    const found = async (params: Params = {}) =>
      idsOf((await page(PATH, params)).items).sort();

    it('Đi hết các trang ra đúng danh sách cũ, đúng thứ tự, cùng dữ liệu', async () => {
      const range = { from: '2026-03-10', to: '2026-05-01' };
      for (const params of [{}, range]) {
        const before = await read<Row[]>(PATH, params);
        const rows: Row[] = [];
        for (let n = 1; rows.length < before.length; n++) {
          const body = await page(PATH, { ...params, page: n, limit: 2 });
          expect(body).toMatchObject({
            total: before.length,
            page: n,
            limit: 2,
          });
          expect(body.items.length).toBeGreaterThan(0);
          rows.push(...body.items);
        }
        expect(rows).toEqual(before);
      }
      expect((await page(PATH)).total).toBe(16);
      const oldest = await page(PATH, { sort: 'createdAt', limit: 1 });
      expect(oldest.items[0]._id).toBe(id(0x311));
    });

    it('Không gửi page: như trước, kể cả limit và báo lỗi tham số lạ', async () => {
      const res = await get('admin', PATH, { limit: 3 }).expect(200);
      expect(res.body).toHaveLength(3);
      expect(res.headers['x-deprecated-unpaged']).toBe('true');
      const wrong: Params[] = [
        { q: 'a' },
        { branchId: id(BRANCH.q1) },
        { limit: 0 },
        { from: '10/03/2026' },
      ];
      for (const params of wrong) {
        await get('admin', PATH, params).expect(400);
      }
    });

    it('from, to theo ngày Việt Nam, tính trọn hai đầu', async () => {
      const day = { from: '2026-03-10', to: '2026-03-10' };
      expect(await found(day)).toEqual([id(0x312), id(0x313)]);
      expect(await found({ to: '2026-03-10' })).toEqual(
        [0x311, 0x312, 0x313].map(id),
      );
    });

    it('Lọc cơ sở: mã lưu trên giao dịch, thiếu thì theo học sinh', async () => {
      const from = '2026-05-01';
      expect(await found({ from, branchId: id(BRANCH.q1) })).toEqual(
        [0x301, 0x303, 0x304, 0x305, 0x309, 0x30a, 0x30b, 0x30c].map(id),
      );
      expect(await found({ from, branchId: id(BRANCH.dongDa) })).toEqual(
        [0x302, 0x306].map(id),
      );
      expect(await found({ from, branchId: id(BRANCH.empty) })).toEqual([]);
      expect(await found({ from, branchId: '' })).toHaveLength(12);
    });

    it('Cùng cơ sở, cùng khoảng ngày: cộng danh sách ra đúng báo cáo doanh thu', async () => {
      const ranges: Array<[string, string]> = [
        ['2026-03-10', '2026-03-10'],
        ['2026-05-01', '2026-05-01'],
        ['2026-01-01', '2026-12-31'],
      ];
      const isRevenue = (p: Row) =>
        p.status === 'success' &&
        !['FAKE', 'SCHOLARSHIP'].includes(p.method) &&
        !p.needsReconciliation;
      for (const [from, to] of ranges) {
        const range = {
          from: vnDateTime(from, '00:00'),
          to: new Date(vnDateTime(to, '00:00').getTime() + 24 * 3600_000),
        };
        for (const branchId of [
          id(BRANCH.q1),
          id(BRANCH.dongDa),
          id(BRANCH.empty),
        ]) {
          const { items } = await page(PATH, { from, to, branchId });
          const kept = items.filter(isRevenue);
          expect({
            total: kept.reduce((sum, p) => sum + p.amount, 0),
            count: kept.length,
          }).toEqual(await revenue.sumRevenue(range, branchId));
        }
      }
      const { items } = await page(PATH, { branchId: id(BRANCH.q1) });
      expect(
        items.filter(isRevenue).reduce((sum, p) => sum + p.amount, 0),
      ).toBe(33_323);
    });

    it('Tìm theo tên, mã, email học sinh hoặc một phần mã giao dịch', async () => {
      const dung = [0x301, 0x306].map(id);
      expect(await found({ q: 'đặng dũng' })).toEqual(dung);
      expect(await found({ q: 'dang' })).toEqual(dung);
      expect(await found({ q: 'hs002' })).toEqual(dung);
      expect(await found({ q: 'indongda@' })).toEqual(dung);
      expect(await found({ q: ' 00030A ' })).toEqual([id(0x30a)]);
      expect(await found({ q: id(0x307) })).toEqual([id(0x307)]);
      expect(await found({ q: '.*' })).toEqual([]);
      expect(await found({ q: 'dang', branchId: id(BRANCH.q1) })).toEqual([
        id(0x301),
      ]);
    });

    it('Lọc theo một hoặc nhiều trạng thái', async () => {
      const other = [0x309].map(id);
      expect(await found({ status: 'failed' })).toEqual(other);
      expect(await found({ status: 'failed,pending' })).toEqual(other);
      expect(await found({ status: 'pending,init' })).toEqual([]);
      expect(await found({ status: 'success,failed' })).toHaveLength(16);
      expect(await found({ status: '' })).toHaveLength(16);
      expect(
        await found({ status: 'success', branchId: id(BRANCH.dongDa) }),
      ).toEqual([0x302, 0x306].map(id));
      // Cách gọi cũ vẫn không nhận tham số này.
      await get('admin', PATH, { status: 'success' }).expect(400);
    });

    it('Tham số sai: 400; không phải admin: 403', async () => {
      const wrong: Params[] = [
        { sort: 'amount' },
        { branchId: 'Quận 1' },
        { from: '2026-02-30' },
        { from: '2026-03-11', to: '2026-03-10' },
        { limit: 201 },
        { status: 'linh-tinh' },
        { status: 'success,' },
        { trangThai: 'success' },
      ];
      for (const params of wrong) {
        await get('admin', PATH, { page: 1, ...params }).expect(400);
      }
      for (const who of ['teacher', 'parent', 'inQ1']) {
        await get(who, PATH, { page: 1 }).expect(403);
        await get(who, PATH).expect(403);
      }
      await get(null, PATH, { page: 1 }).expect(401);
    });
  });
});
