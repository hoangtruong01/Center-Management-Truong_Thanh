/**
 * FIN-12: nợ quá hạn tính theo ngày lúc đọc, không cần ai đóng tiền thì số vẫn đúng.
 * Quá hạn = đã qua hết ngày đến hạn theo giờ VN. Sức khoẻ lớp, báo cáo tuần, danh sách khoản
 * thu và file Excel công nợ ra cùng một số.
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
import { addDaysToDateKey, vnDateKey, vnDateTime } from '../src/utils/vn-time';

const FEE = 1_000_000;

describe('FIN-12: nợ quá hạn đúng theo ngày (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<any>;
  let classes: Model<any>;
  let classReqs: Model<any>;
  let studentReqs: Model<any>;
  let token: string;
  let studentIds: Types.ObjectId[];

  const http = () => request(app.getHttpServer());
  const get = (url: string) => http().get(url).set('Authorization', `Bearer ${token}`);
  /** Hạn nộp cách hôm nay `offset` ngày; giờ VN tuỳ chọn để thử 2 đầu của ngày. */
  const dueAt = (offset: number, time = '07:00') =>
    vnDateTime(addDaysToDateKey(vnDateKey(new Date()), offset), time);

  /** Tạo khoản thu qua API khi còn trong hạn, rồi dời hạn nộp để giả lập thời gian trôi. */
  const seed = async (due: Date) => {
    const cls = await classes.create({ name: 'Toán 9A', studentIds });
    const res = await http()
      .post('/payment-requests/class')
      .set('Authorization', `Bearer ${token}`)
      .send({ classId: String(cls._id), title: 'Học phí', amount: FEE, dueDate: dueAt(5).toISOString() });
    expect(res.status).toBe(201);
    const id = res.body.classRequest._id as string;
    await classReqs.updateOne({ _id: id }, { dueDate: due });
    await studentReqs.updateMany({ classPaymentRequestId: new Types.ObjectId(id) }, { dueDate: due });
    return { id, reqs: await studentReqs.find({ classPaymentRequestId: new Types.ObjectId(id) }) };
  };
  const healthOf = async (id: string, query = '') => {
    const { body } = await get(`/admin/finance/class-health${query}`).expect(200);
    return body.find((h: any) => h.classRequestId === id);
  };

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    users = app.get(getModelToken('User'));
    classes = app.get(getModelToken('ClassEntity'));
    classReqs = app.get(getModelToken('ClassPaymentRequest'));
    studentReqs = app.get(getModelToken('StudentPaymentRequest'));
    const passwordHash = await bcrypt.hash('Test123!', 4);
    await users.create({
      name: 'Admin', email: 'admin@od.test', passwordHash, role: 'admin', status: 'active',
    });
    const students = await users.create(
      Array.from({ length: 10 }, (_, i) => ({
        name: `HS ${i}`, email: `hs${i}@od.test`, passwordHash, role: 'student', status: 'active',
      })),
    );
    studentIds = students.map((s: any) => s._id);
    const login = await http()
      .post('/auth/login')
      .send({ email: 'admin@od.test', password: 'Test123!' });
    token = login.body.accessToken;
  });

  afterEach(async () => {
    await Promise.all([classReqs.deleteMany({}), studentReqs.deleteMany({}), classes.deleteMany({})]);
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it.each([
    ['quá hạn 1 ngày (cuối ngày hôm qua)', dueAt.bind(null, -1, '23:59'), 10 * FEE],
    ['đến hạn hôm nay (đầu ngày)', dueAt.bind(null, 0, '00:00'), 0],
    ['đến hạn hôm nay (cuối ngày)', dueAt.bind(null, 0, '23:59'), 0],
    ['đến hạn ngày mai', dueAt.bind(null, 1, '00:00'), 0],
  ])('%s, chưa ai đóng tiền', async (_name, due, expected) => {
    const { id } = await seed(due());
    expect((await healthOf(id)).snapshot.overdueDebtAmount).toBe(expected);
  });

  it('không tính khoản đã đóng và đã huỷ; 4 nơi ra cùng một số', async () => {
    const { id, reqs } = await seed(dueAt(-1));
    await studentReqs.updateOne({ _id: reqs[0]._id }, { status: 'paid', paidAt: new Date() });
    await studentReqs.updateOne({ _id: reqs[1]._id }, { status: 'cancelled' });
    const expected = 8 * FEE;

    expect((await healthOf(id)).snapshot.overdueDebtAmount).toBe(expected);

    const weekly = await get('/admin/finance/weekly-class-report').expect(200);
    expect(weekly.body.summary.totalOverdueDebt).toBe(expected);
    expect(weekly.body.topRisks[0].overdueDebtAmount).toBe(expected);

    const list = await get('/payment-requests/class').expect(200);
    expect(list.body.find((r: any) => r._id === id).financialSnapshot.overdueDebtAmount).toBe(expected);

    const xlsx = await get('/reports/tuition-debt.xlsx')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.body as unknown as ArrayBuffer);
    const cells: string[] = [];
    wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => cells.push(c.text))));
    expect(cells.some((t) => t.includes('Tổng nợ quá hạn: 8.000.000đ (8 học sinh)'))).toBe(true);
  });

  it('đọc không ghi vào DB', async () => {
    const { id } = await seed(dueAt(-1));
    await healthOf(id);
    await get('/payment-requests/class').expect(200);
    const saved: any = await classReqs.findById(id).lean();
    expect(saved.financialSnapshot.overdueDebtAmount).toBe(0);
  });

  it('mức rủi ro: lớp thu đủ tốt nhưng còn nợ quá hạn thì không còn xanh, lọc theo mức cũng đúng', async () => {
    const { id, reqs } = await seed(dueAt(0));
    await studentReqs.updateMany(
      { _id: { $in: reqs.slice(1).map((r: any) => r._id) } },
      { status: 'paid', paidAt: new Date() },
    );
    // 9/10 HS đã đóng: mức lưu là xanh.
    await classReqs.updateOne({ _id: id }, { 'financialSnapshot.riskLevel': 'green' });
    expect((await healthOf(id, '?risk=green')).snapshot.riskLevel).toBe('green');

    await studentReqs.updateOne({ _id: reqs[0]._id }, { dueDate: dueAt(-1) });
    expect(await healthOf(id, '?risk=green')).toBeUndefined();
    expect((await healthOf(id, '?risk=yellow')).snapshot).toMatchObject({
      riskLevel: 'yellow',
      overdueDebtAmount: FEE,
    });
  });
});
