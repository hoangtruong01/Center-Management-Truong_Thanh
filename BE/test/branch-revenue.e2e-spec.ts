/**
 * BE-15: doanh thu theo chi nhánh trong aggregate (không tự đổi kiểu) phải tính đủ:
 * - payment.branchId dạng ObjectId và dạng chuỗi cũ (backfill-payments.js),
 * - payment không có branchId -> lấy theo User.branchId (lưu dạng CHUỖI).
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getConnectionToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import { AppModule } from '../src/app.module';
import { FinanceService } from '../src/finance/finance.service';
import { AdminStatsService } from '../src/admin-stats/admin-stats.service';

describe('Doanh thu theo chi nhánh (BE-15) (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let connection: Connection;

  const branch = new Types.ObjectId();
  const otherBranch = new Types.ObjectId();
  const student = new Types.ObjectId();
  const now = new Date();

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    connection = app.get<Connection>(getConnectionToken());

    const db = connection.db!;
    await db.collection('users').insertOne({
      _id: student,
      name: 'HS',
      role: 'student',
      branchId: branch.toHexString(), // User.branchId là chuỗi
    });
    await db.collection('payments').insertMany([
      // Không có branchId: phải lấy theo chi nhánh của học sinh
      { studentId: student, amount: 100, status: 'success', paidAt: now },
      // branchId ObjectId
      {
        studentId: student,
        amount: 50,
        status: 'success',
        paidAt: now,
        branchId: branch,
      },
      // branchId chuỗi cũ
      {
        studentId: student,
        amount: 7,
        status: 'success',
        paidAt: now,
        branchId: branch.toHexString(),
      },
      // Chi nhánh khác: không được tính
      {
        studentId: student,
        amount: 999,
        status: 'success',
        paidAt: now,
        branchId: otherBranch,
      },
      // Chưa thanh toán: không được tính
      {
        studentId: student,
        amount: 1000,
        status: 'pending',
        createdAt: now,
        branchId: branch,
      },
    ]);
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('finance: tính đủ 3 dạng (ObjectId, chuỗi, theo học sinh)', async () => {
    const finance = app.get(FinanceService) as unknown as {
      aggregateRevenueByMonth: (
        b: string,
        s: Date,
        e: Date,
      ) => Promise<Array<{ month: number; amount: number }>>;
    };
    const start = new Date(now.getTime() - 24 * 3600 * 1000);
    const end = new Date(now.getTime() + 24 * 3600 * 1000);
    const rows = await finance.aggregateRevenueByMonth(
      branch.toHexString(),
      start,
      end,
    );
    const total = rows.reduce((s, r) => s + r.amount, 0);
    // Trước BE-15: chỉ 50 (bỏ sót bản không có branchId và bản branchId dạng chuỗi).
    expect(total).toBe(157);
  });

  it('admin-stats: doanh thu tháng này theo chi nhánh tính đủ', async () => {
    const stats = app.get(AdminStatsService) as unknown as {
      getRevenueStats: (b?: string) => Promise<{ thisMonth: number }>;
    };
    const res = await stats.getRevenueStats(branch.toHexString());
    expect(res.thisMonth).toBe(157);
  });
});
