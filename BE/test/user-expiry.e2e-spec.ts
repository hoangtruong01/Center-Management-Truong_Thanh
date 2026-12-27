/** DAT-12: tài khoản mới không còn hạn 5 năm; script gỡ expiresAt mặc định chạy thử. */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Db } from 'mongodb';
import { AppModule } from '../src/app.module';
import { UserRole } from '../src/common/enums/role.enum';
import { runUnsetUserExpiry } from '../src/scripts/unset-user-expiry';
import { UsersService } from '../src/users/users.service';

describe('DAT-12: bỏ hạn tài khoản (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;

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
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('tạo user mới không có expiresAt; script chỉ gỡ đúng trường này khi ghi thật', async () => {
    const col = app.get(getModelToken('User')).collection;
    const db = app.get(getModelToken('User')).db.db as Db;
    await app.get(UsersService).create({
      name: 'Mới',
      email: 'moi@d12.test',
      password: 'Test123!',
      role: UserRole.Student,
    } as never);
    expect(await col.findOne({ email: 'moi@d12.test' })).not.toHaveProperty(
      'expiresAt',
    );

    const old = {
      name: 'Cũ',
      email: 'cu@d12.test',
      role: 'student',
      studentCode: 'HS9',
    };
    await col.insertOne({ ...old, expiresAt: new Date() });
    expect(await runUnsetUserExpiry(db, 'dry-run')).toEqual({
      users: 2,
      withExpiry: 1,
      updated: 0,
    });
    expect(await col.findOne({ email: old.email })).toHaveProperty('expiresAt');
    expect(await runUnsetUserExpiry(db, 'apply')).toEqual({
      users: 2,
      withExpiry: 1,
      updated: 1,
    });
    const { _id, ...after } = await col.findOne({ email: old.email });
    expect(after).toEqual({ ...old });
    expect(_id).toBeDefined();
  });
});
