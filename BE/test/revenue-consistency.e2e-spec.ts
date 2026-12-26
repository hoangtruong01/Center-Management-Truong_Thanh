/**
 * FIN-02: một nguồn doanh thu.
 * - Loại FAKE, loại giao dịch cần đối soát, không cộng học bổng.
 * - Mốc tháng theo giờ VN (23:30 ngày 31/1 thuộc tháng 1; 00:30 ngày 1/2 thuộc tháng 2).
 * - byMethod khoá theo enum thật (PAYOS/CASH) và còn khoá cũ 1 đợt.
 * - finance-overview, finance dashboard, admin stats ra cùng doanh thu tháng.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import {
  Payment,
  PaymentDocument,
  PaymentMethod,
  PaymentStatus,
} from '../src/payments/schemas/payment.schema';
import { RevenueService } from '../src/finance/revenue.service';
import {
  startOfMonthVN,
  startOfYearVN,
  vnYearMonth,
} from '../src/utils/vn-time';

describe('FIN-02: một nguồn doanh thu (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let payments: Model<PaymentDocument>;
  let revenue: RevenueService;
  let adminToken: string;
  const student = new Types.ObjectId();

  const pay = (
    amount: number,
    paidAt: Date,
    extra: Partial<Record<string, unknown>> = {},
  ) => ({
    requestIds: [new Types.ObjectId()],
    paidBy: student,
    studentId: student,
    amount,
    method: PaymentMethod.PAYOS,
    status: PaymentStatus.SUCCESS,
    paidAt,
    ...extra,
  });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    payments = app.get(getModelToken(Payment.name));
    revenue = app.get(RevenueService);

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    await users.create({
      name: 'Admin',
      email: 'admin@fin02.test',
      passwordHash: await bcrypt.hash('Test123!', 10),
      role: UserRole.Admin,
      status: UserStatus.Active,
    });
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@fin02.test', password: 'Test123!' });
    adminToken = login.body.accessToken;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('RevenueService (năm 2025, dữ liệu riêng)', () => {
    beforeAll(async () => {
      await payments.insertMany([
        // 23:30 ngày 31/1/2025 giờ VN = 16:30 UTC → tháng 1
        pay(100_000, new Date('2025-01-31T16:30:00.000Z')),
        // 00:30 ngày 1/2/2025 giờ VN = 17:30 UTC ngày 31/1 → tháng 2
        pay(200_000, new Date('2025-01-31T17:30:00.000Z'), {
          method: PaymentMethod.CASH,
        }),
        // Không tính: FAKE, cần đối soát, học bổng, chưa thành công
        pay(9_000_000, new Date('2025-01-15T03:00:00.000Z'), {
          method: PaymentMethod.FAKE,
        }),
        pay(8_000_000, new Date('2025-01-15T03:00:00.000Z'), {
          needsReconciliation: true,
        }),
        pay(300_000, new Date('2025-01-15T03:00:00.000Z'), {
          method: PaymentMethod.SCHOLARSHIP,
        }),
        pay(7_000_000, new Date('2025-01-15T03:00:00.000Z'), {
          status: PaymentStatus.PENDING,
        }),
      ]);
    });

    const year2025 = { from: startOfYearVN(2025), to: startOfYearVN(2026) };

    it('mốc tháng theo giờ VN ở 2 giờ biên', async () => {
      const rows = await revenue.revenueByMonth(year2025);
      expect(rows).toEqual([
        { month: '2025-01', revenue: 100_000, count: 1 },
        { month: '2025-02', revenue: 200_000, count: 1 },
      ]);
      const jan = await revenue.sumRevenue({
        from: startOfMonthVN(2025, 1),
        to: startOfMonthVN(2025, 2),
      });
      expect(jan.total).toBe(100_000);
    });

    it('loại FAKE, giao dịch cần đối soát và học bổng khỏi doanh thu', async () => {
      const sum = await revenue.sumRevenue(year2025);
      expect(sum).toEqual({ total: 300_000, count: 2 });
    });

    it('byMethod theo enum thật, học bổng trả riêng', async () => {
      expect(await revenue.revenueByMethod(year2025)).toEqual({
        PAYOS: 100_000,
        CASH: 200_000,
        SCHOLARSHIP: 300_000,
      });
    });

    it('finance-overview: byMethod khác 0, có cả khoá cũ, tổng không gồm học bổng', async () => {
      const res = await request(app.getHttpServer())
        .get('/payments/admin/finance-overview')
        .query({ from: '2025-01-01T00:00:00+07:00', to: '2025-12-31T23:59:59+07:00' })
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(res.body.byMethod).toEqual({
        PAYOS: 100_000,
        CASH: 200_000,
        SCHOLARSHIP: 300_000,
        vnpay_test: 100_000,
        cash: 200_000,
        scholarship: 300_000,
      });
      expect(res.body.summary).toMatchObject({
        totalRevenue: 300_000,
        payosRevenue: 100_000,
        vnpayRevenue: 100_000,
        cashRevenue: 200_000,
        scholarshipAmount: 300_000,
      });
      expect(res.body.monthlyData.map((m: { month: string }) => m.month)).toEqual([
        '2025-01',
        '2025-02',
      ]);
    });

    it('finance dashboard năm 2025: tháng 1 và tháng 2 đúng theo giờ VN', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/finance/dashboard')
        .query({ branchId: 'ALL', year: 2025 })
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(res.body.summary.totalRevenue).toBe(300_000);
      const byMonth = res.body.chart.revenueByMonth as Array<{
        month: number;
        amount: number;
      }>;
      expect(byMonth.find((m) => m.month === 1)?.amount).toBe(100_000);
      expect(byMonth.find((m) => m.month === 2)?.amount).toBe(200_000);
    });
  });

  it('cùng dữ liệu tháng này: 3 API trả cùng doanh thu tháng', async () => {
    const { year, month } = vnYearMonth(new Date());
    const start = startOfMonthVN(year, month);
    const inMonth = new Date(start.getTime() + 60 * 60 * 1000); // 01:00 ngày 1 giờ VN
    await payments.insertMany([
      pay(1_100_000, inMonth),
      pay(400_000, inMonth, { method: PaymentMethod.CASH }),
      pay(5_000_000, inMonth, { method: PaymentMethod.FAKE }),
      pay(6_000_000, inMonth, { needsReconciliation: true }),
      // 30 phút trước đầu tháng (giờ VN): thuộc tháng trước
      pay(2_000_000, new Date(start.getTime() - 30 * 60 * 1000)),
    ]);
    const expected = 1_500_000;
    const auth = { Authorization: `Bearer ${adminToken}` };

    const overview = await request(app.getHttpServer())
      .get('/payments/admin/finance-overview')
      .query({ from: start.toISOString(), to: new Date().toISOString() })
      .set(auth)
      .expect(200);
    expect(overview.body.summary.totalRevenue).toBe(expected);

    const dashboard = await request(app.getHttpServer())
      .get('/admin/finance/dashboard')
      .query({ branchId: 'ALL', year })
      .set(auth)
      .expect(200);
    const thisMonth = (
      dashboard.body.chart.revenueByMonth as Array<{ month: number; amount: number }>
    ).find((m) => m.month === month);
    expect(thisMonth?.amount).toBe(expected);

    const stats = await request(app.getHttpServer())
      .get('/admin/stats/overview')
      .set(auth)
      .expect(200);
    expect(stats.body.overview.revenue.thisMonth).toBe(expected);
  });
});
