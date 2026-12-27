/**
 * DAT-01: lời mời dùng một lần (giữ chỗ nguyên tử), không mời vai trò admin,
 * trùng email ở by-invite trả cùng câu như đăng ký thường (không lộ email đã có).
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import {
  InviteToken,
  InviteTokenDocument,
} from '../src/invites/schemas/invite-token.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

describe('DAT-01: lời mời nguyên tử (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  let invites: Model<InviteTokenDocument>;
  let adminToken: string;

  const http = () => request(app.getHttpServer());

  const createInvite = async (role: UserRole = UserRole.Student) => {
    const res = await http()
      .post('/invites/create')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role, branchId: 'branch-1' })
      .expect(201);
    return res.body.token as string;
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
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    users = app.get(getModelToken(User.name));
    invites = app.get(getModelToken(InviteToken.name));

    await users.create({
      name: 'Admin',
      email: 'admin@inv.test',
      passwordHash: await bcrypt.hash('Admin123!', 10),
      role: UserRole.Admin,
      status: UserStatus.Active,
    });
    const login = await http()
      .post('/auth/login')
      .send({ email: 'admin@inv.test', password: 'Admin123!' })
      .expect(201);
    adminToken = login.body.accessToken;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('5 request song song cùng token: đúng 1 tài khoản được tạo', async () => {
    const token = await createInvite();
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        http()
          .post('/auth/register/by-invite')
          .send({
            token,
            name: `HS ${i}`,
            email: `race${i}@inv.test`,
            password: 'Student123',
          }),
      ),
    );
    const ok = results.filter((r) => r.status === 201);
    const denied = results.filter((r) => r.status === 403);
    expect(ok).toHaveLength(1);
    expect(denied).toHaveLength(4);
    denied.forEach((r) => expect(r.body.code).toBe('INVITE_INVALID'));

    const created = await users.countDocuments({
      email: { $regex: /^race\d@inv\.test$/ },
    });
    expect(created).toBe(1);
    const doc = await invites.findOne({ token }).lean();
    expect(doc?.usedAt).toBeTruthy();

    // Dùng lại sau khi đã dùng: 403 chung.
    await http()
      .post('/auth/register/by-invite')
      .send({ token, name: 'X', email: 'again@inv.test', password: 'Student123' })
      .expect(403);
  });

  it('tạo lời mời vai trò admin trả 400', async () => {
    await http()
      .post('/invites/create')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: UserRole.Admin, branchId: 'branch-1' })
      .expect(400);
  });

  it('lời mời admin cũ (tạo trước DAT-01) không đăng ký được', async () => {
    await invites.create({
      token: 'legacy-admin-token',
      role: UserRole.Admin,
      branchId: 'branch-1',
      expiredAt: new Date(Date.now() + 60_000),
      createdBy: 'x',
    });
    const res = await http()
      .post('/auth/register/by-invite')
      .send({
        token: 'legacy-admin-token',
        name: 'Kẻ xấu',
        email: 'evil@inv.test',
        password: 'Student123',
      })
      .expect(403);
    expect(res.body.code).toBe('INVITE_INVALID');
    expect(await users.countDocuments({ email: 'evil@inv.test' })).toBe(0);
  });

  it('token sai và token hết hạn trả cùng 403 INVITE_INVALID', async () => {
    await invites.create({
      token: 'expired-token',
      role: UserRole.Student,
      branchId: 'branch-1',
      expiredAt: new Date(Date.now() - 1000),
      createdBy: 'x',
    });
    for (const token of ['khong-ton-tai', 'expired-token']) {
      const res = await http()
        .post('/auth/register/by-invite')
        .send({ token, name: 'A', email: 'a@inv.test', password: 'Student123' })
        .expect(403);
      expect(res.body.code).toBe('INVITE_INVALID');
    }
  });

  it('email trùng: trả giống hệt đăng ký thành công, token được nhả để dùng lại', async () => {
    const token = await createInvite();
    const dup = await http()
      .post('/auth/register/by-invite')
      .send({
        token,
        name: 'Trùng',
        email: 'ADMIN@inv.test',
        password: 'Student123',
      })
      .expect(201);

    const token2 = await createInvite();
    const fresh = await http()
      .post('/auth/register/by-invite')
      .send({
        token: token2,
        name: 'Mới',
        email: 'fresh@inv.test',
        password: 'Student123',
      })
      .expect(201);
    expect(dup.body).toEqual(fresh.body);

    const doc = await invites.findOne({ token }).lean();
    expect(doc?.usedAt ?? null).toBeNull();
    expect(doc?.reservedAt ?? null).toBeNull();
    // Token vẫn dùng được với email khác.
    await http()
      .post('/auth/register/by-invite')
      .send({
        token,
        name: 'Lần 2',
        email: 'second@inv.test',
        password: 'Student123',
      })
      .expect(201);
  });

  it('token bị giữ quá 2 phút (request chết) thì dùng lại được', async () => {
    const token = await createInvite();
    await invites.updateOne(
      { token },
      { $set: { reservedAt: new Date(Date.now() - 3 * 60 * 1000) } },
    );
    await http()
      .post('/auth/register/by-invite')
      .send({
        token,
        name: 'Sau treo',
        email: 'stale@inv.test',
        password: 'Student123',
      })
      .expect(201);
  });

  it('có TTL index trên expiredAt (30 ngày)', async () => {
    await invites.syncIndexes();
    const idx = await invites.collection.indexes();
    const ttl = idx.find((i) => i.name === 'invite_expired_ttl');
    expect(ttl?.expireAfterSeconds).toBe(30 * 24 * 60 * 60);
  });
});
