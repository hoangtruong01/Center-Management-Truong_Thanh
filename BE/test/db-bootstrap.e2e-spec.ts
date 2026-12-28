/**
 * Khởi tạo database mới (runbook Đợt 1, nhánh A): tạo đủ index cho mọi model
 * và tạo tài khoản quản trị đầu tiên không dùng mật khẩu cố định.
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Connection } from 'mongoose';
import * as bcrypt from 'bcrypt';
import { MODEL_REGISTRY } from '../src/scripts/model-registry';
import { indexTargets, syncIndexes } from '../src/scripts/sync-indexes';
import { seedAdmin } from '../src/scripts/seed-admin';
import {
  assertNotProduction,
  generatePassword,
  resolveSeedPassword,
} from '../src/scripts/seed-safety';

describe('Khởi tạo database mới (e2e)', () => {
  let mongo: MongoMemoryServer;
  let connection: Connection;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    connection = await mongoose
      .createConnection(mongo.getUri('bootstrap'), { autoIndex: false })
      .asPromise();
  }, 120000);

  afterAll(async () => {
    if (connection) await connection.close();
    if (mongo) await mongo.stop();
  });

  it('db:indexes --all phủ mọi model trong registry, mặc định chỉ model Đợt 1 + 3 + 4 + 7', () => {
    expect(indexTargets(false).map((t) => t.modelName)).toEqual([
      'Session',
      'Attendance',
      'Notification',
      'Payment',
      'ClassPaymentRequest', // Đợt 3 (FIN-03)
      'InviteToken', // Đợt 3 (DAT-01)
      'ApprovalRequest', // Đợt 4 (ACC-02)
      'User', // Đợt 4 (DAT-03)
      'ClassEntity', // Đợt 4 (DAT-03)
      'RefreshSession', // Đợt 7 (DAT-08)
      'Grade', // Đợt 4 (DAT-05)
      'Submission', // Đợt 4 (DAT-05)
    ]);
    const all = indexTargets(true).map((t) => t.modelName);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual(MODEL_REGISTRY.map((m) => m.name).sort());
  });

  it('db:indexes --all trên database trống tạo đủ index, chạy lại không còn thiếu', async () => {
    const results = await syncIndexes(connection, {
      checkOnly: false,
      all: true,
    });
    expect(results.filter((r) => r.error)).toEqual([]);
    expect(results).toHaveLength(MODEL_REGISTRY.length);

    // Email người dùng là unique: chỉ có khi tạo index cho cả model User.
    const userIndexes = await connection.db!.collection('users').indexes();
    expect(
      userIndexes.some((i) => i.key.email === 1 && i.unique === true),
    ).toBe(true);

    const again = await syncIndexes(connection, {
      checkOnly: true,
      all: true,
    });
    expect(again.every((r) => r.missingBefore.length === 0)).toBe(true);
  });

  it('seed:admin tạo 1 quản trị viên, mật khẩu ngẫu nhiên, buộc đổi mật khẩu; chạy lại không tạo thêm', async () => {
    const first = await seedAdmin(connection, {
      email: 'QuanTri@Example.vn',
      env: {},
    });
    expect(first.status).toBe('created');
    if (first.status !== 'created') return;
    expect(first.seedPassword.generated).toBe(true);
    expect(first.seedPassword.password).toHaveLength(16);
    expect(first.seedPassword.password).not.toBe('123456');

    const user = await connection
      .db!.collection('users')
      .findOne({ email: 'quantri@example.vn' });
    expect(user?.role).toBe('admin');
    expect(user?.status).toBe('active');
    expect(user?.mustChangePassword).toBe(true);
    expect(
      await bcrypt.compare(first.seedPassword.password, user!.passwordHash),
    ).toBe(true);

    const second = await seedAdmin(connection, {
      email: 'khac@example.vn',
      env: {},
    });
    expect(second).toEqual({
      status: 'admin-exists',
      email: 'quantri@example.vn',
    });
    expect(
      await connection
        .db!.collection('users')
        .countDocuments({ role: 'admin' }),
    ).toBe(1);
  });

  it('quy tắc an toàn seed: mật khẩu từ env, chặn 123456/ngắn, chặn seed demo trên production', () => {
    expect(
      resolveSeedPassword('SEED_PASSWORD', { SEED_PASSWORD: 'MatKhau#2027' }),
    ).toEqual({
      password: 'MatKhau#2027',
      generated: false,
    });
    expect(() =>
      resolveSeedPassword('SEED_PASSWORD', { SEED_PASSWORD: '123456' }),
    ).toThrow();
    expect(() =>
      resolveSeedPassword('SEED_PASSWORD', { SEED_PASSWORD: 'ngan' }),
    ).toThrow();
    expect(generatePassword()).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(generatePassword()).not.toBe(generatePassword());

    expect(() =>
      assertNotProduction('npm run seed', { NODE_ENV: 'production' }),
    ).toThrow(/seed:admin/);
    expect(() =>
      assertNotProduction('npm run seed', { NODE_ENV: 'development' }),
    ).not.toThrow();
  });
});
