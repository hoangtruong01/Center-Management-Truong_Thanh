import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { ThrottlerStorage } from '@nestjs/throttler';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { createHash } from 'crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import {
  RefreshSession,
  RefreshSessionDocument,
} from '../src/auth/refresh-sessions/refresh-session.schema';
import {
  REFRESH_GRACE_MS,
  RefreshSessionsService,
} from '../src/auth/refresh-sessions/refresh-sessions.service';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { AppValidationPipe } from '../src/common/validation';
import {
  PushToken,
  PushTokenDocument,
} from '../src/push/schemas/push-token.schema';
import { User, UserDocument } from '../src/users/schemas/user.schema';

/**
 * DAT-08: xoay vòng refresh token. Mỗi phiên (một lần đăng nhập) chỉ có một token còn hiệu lực;
 * mất phản hồi thì gửi lại token cũ vẫn vào được, còn token đã qua hai lần đổi thì thu hồi phiên.
 */
describe('Xoay vòng refresh token (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let sessions: Model<RefreshSessionDocument>;
  let users: Model<UserDocument>;
  let pushTokens: Model<PushTokenDocument>;
  let jwt: JwtService;
  let userId: string;
  let otherId: string;

  const PASSWORD = 'Test123!';
  const REVOKED = {
    statusCode: 401,
    code: 'AUTH_SESSION_REVOKED',
    message: 'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại',
  };
  type Tokens = { accessToken: string; refreshToken: string };
  type Claims = { sid?: string; jti?: string; iat: number; exp: number };

  const http = () => request(app.getHttpServer());
  const login = async (): Promise<Tokens> =>
    (
      await http()
        .post('/auth/login')
        .send({ email: 'hs@rotate.test', password: PASSWORD })
        .expect(201)
    ).body as Tokens;
  const send = (refreshToken: string) =>
    http().post('/auth/refresh').send({ refreshToken });
  const refresh = async (token: string) =>
    ((await send(token).expect(201)).body as Tokens).refreshToken;
  const refused = async (token: string) =>
    expect((await send(token).expect(401)).body).toEqual(REVOKED);
  const claims = (token: string) => jwt.decode<Claims>(token);
  const saved = (token: string) =>
    sessions.findById(claims(token).sid).lean().exec();
  /** Coi như lần đổi gần nhất của phiên đã qua 30 giây ân hạn. */
  const afterGrace = async (token: string) => {
    const session = await saved(token);
    await sessions.updateOne(
      { _id: session!._id },
      {
        rotatedAt: new Date(
          session!.rotatedAt!.getTime() - REFRESH_GRACE_MS - 1000,
        ),
      },
    );
  };
  /** Token cấp trước DAT-08: không có sid, jti. */
  const legacyToken = (expiresIn: '7d' | '-1s' = '7d') =>
    jwt.sign(
      { sub: userId, email: 'hs@rotate.test', role: 'student', tv: 0 },
      { secret: 'test-refresh', expiresIn },
    );

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      // Cả file gọi /auth/refresh quá 120 lượt/phút nên không đếm lượt ở đây.
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: () =>
          Promise.resolve({
            totalHits: 1,
            timeToExpire: 60,
            isBlocked: false,
            timeToBlockExpire: 0,
          }),
      })
      .compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();
    sessions = app.get(getModelToken(RefreshSession.name));
    users = app.get(getModelToken(User.name));
    pushTokens = app.get(getModelToken(PushToken.name));
    jwt = app.get(JwtService, { strict: false });

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const add = async (email: string) =>
      (
        await users.create({
          name: email,
          email,
          passwordHash,
          role: UserRole.Student,
          status: UserStatus.Active,
        })
      )._id.toString();
    userId = await add('hs@rotate.test');
    otherId = await add('khac@rotate.test');
  });

  beforeEach(async () => {
    await sessions.deleteMany({});
    await pushTokens.deleteMany({});
    await users.updateOne(
      { _id: userId },
      { tokenVersion: 0, status: UserStatus.Active },
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('đổi token', () => {
    it('mỗi lần làm mới ra một token khác, dùng tiếp được; database không lưu token', async () => {
      let token = (await login()).refreshToken;
      const seen = new Set([token]);
      for (let i = 0; i < 4; i++) {
        token = await refresh(token);
        seen.add(token);
      }
      expect(seen.size).toBe(5);

      const all = await sessions.find().lean();
      expect(all).toHaveLength(1);
      expect(all[0].current).toBe(claims(token).jti);
      expect(all[0].userId.toString()).toBe(userId);
      for (const t of seen) expect(JSON.stringify(all)).not.toContain(t);
    });

    it('gửi lại token cũ trong 30 giây: nhận đúng token kế tiếp đã cấp', async () => {
      const first = (await login()).refreshToken;
      const second = await refresh(first);
      expect(await refresh(first)).toBe(second);

      // 25 giây sau vẫn ký ra đúng token đã cấp: cùng jti, cùng giờ cấp, cùng hạn.
      const rotatedAt = new Date(Date.now() - 25_000);
      await sessions.updateOne({ _id: claims(first).sid }, { rotatedAt });
      const again = claims(await refresh(first));
      expect(again.jti).toBe(claims(second).jti);
      expect(again.iat).toBe(Math.floor(rotatedAt.getTime() / 1000));
      expect(again.exp - again.iat).toBe(7 * 24 * 3600);
      // Token đó vẫn là token đang hiệu lực.
      await refresh(second);
    });

    it('nhiều yêu cầu song song: nhận cùng một token', async () => {
      for (let round = 0; round < 5; round++) {
        const { refreshToken } = await login();
        const got = await Promise.all(
          Array.from({ length: 10 }, () => refresh(refreshToken)),
        );
        expect(new Set(got).size).toBe(1);
        expect((await saved(got[0]))!.current).toBe(claims(got[0]).jti);
      }
    });

    it('mất phản hồi: quá 30 giây gửi lại token cũ vẫn vào được, token kế tiếp bị bỏ', async () => {
      const first = (await login()).refreshToken;
      const lost = await refresh(first);
      await afterGrace(first);

      const again = await refresh(first);
      expect(again).not.toBe(lost);
      expect((await saved(first))!.current).toBe(claims(again).jti);
      // Token bị bỏ mà có người gửi: thu hồi cả phiên.
      await refused(lost);
      await refused(again);
    });

    it('mất phản hồi, gửi lại song song sau 30 giây: vẫn cùng một token', async () => {
      for (let round = 0; round < 5; round++) {
        const first = (await login()).refreshToken;
        await refresh(first);
        await afterGrace(first);
        const got = await Promise.all(
          Array.from({ length: 10 }, () => refresh(first)),
        );
        expect(new Set(got).size).toBe(1);
        await refresh(got[0]);
      }
    });

    it('token kế tiếp đã dùng mà gửi lại token cũ: thu hồi cả phiên, phiên máy khác giữ nguyên', async () => {
      const first = (await login()).refreshToken;
      const otherDevice = (await login()).refreshToken;
      const second = await refresh(first);
      const third = await refresh(second);

      await refused(first);
      await refused(third);
      await refused(second);
      await refresh(otherDevice);
    });

    it('token cũ và token mới gửi cùng lúc: không bao giờ có hai token cùng hiệu lực', async () => {
      for (let round = 0; round < 10; round++) {
        const first = (await login()).refreshToken;
        const second = await refresh(first);
        await afterGrace(first);
        const results = await Promise.all([
          send(first),
          send(second),
          send(first),
          send(second),
        ]);
        const session = (await saved(first))!;
        const alive = new Set(
          results
            .filter((r) => r.status === 201)
            .map((r) => (r.body as Tokens).refreshToken)
            .filter((t) => claims(t).jti === session.current),
        );
        expect(results.every((r) => [201, 401].includes(r.status))).toBe(true);
        // Một bên đã dùng token mới trong khi bên kia dùng token cũ: phiên phải bị thu hồi.
        expect(session.revokedAt).toBeInstanceOf(Date);
        expect(alive.size).toBeLessThanOrEqual(1);
        for (const r of results) {
          if (r.status === 201) {
            await refused((r.body as Tokens).refreshToken);
          }
        }
      }
    });
  });

  describe('hạn lưu bản ghi', () => {
    it('TTL theo hạn token cấp sau cùng; phiên bị thu hồi vẫn còn tới lúc đó', async () => {
      const indexes = await sessions.collection.indexes();
      expect(indexes).toContainEqual(
        expect.objectContaining({
          key: { expiresAt: 1 },
          expireAfterSeconds: 0,
        }),
      );

      const first = (await login()).refreshToken;
      expect((await saved(first))!.expiresAt.getTime()).toBe(
        claims(first).exp * 1000,
      );
      await sessions.updateOne(
        { _id: claims(first).sid },
        { expiresAt: new Date(Date.now() + 1000) },
      );
      const second = await refresh(first);
      const expiresAt = new Date(claims(second).exp * 1000);
      expect((await saved(first))!.expiresAt).toEqual(expiresAt);

      await refresh(second);
      await refused(first);
      const revoked = (await saved(first))!;
      expect(revoked.revokedAt).toBeInstanceOf(Date);
      expect(revoked.expiresAt.getTime()).toBeGreaterThanOrEqual(
        expiresAt.getTime(),
      );
    });
  });

  describe('token cấp trước khi có xoay vòng', () => {
    it('vẫn nhận tới khi hết hạn, lần làm mới đầu đổi sang kiểu mới', async () => {
      const old = legacyToken();
      const a = await refresh(old);
      expect(claims(a)).toMatchObject({
        sid: expect.any(String),
        jti: expect.any(String),
      });
      // Hai tab cùng giữ token cũ: mỗi tab có phiên riêng, không ai văng.
      const b = await refresh(old);
      expect(claims(b).sid).not.toBe(claims(a).sid);
      await refresh(a);
      await refresh(b);
    });

    it('hết hạn thì 401', async () => {
      await send(legacyToken('-1s')).expect(401);
    });
  });

  describe('POST /auth/logout', () => {
    const logout = (body: object) => http().post('/auth/logout').send(body);
    const DONE = { message: 'Đã đăng xuất' };

    it('thu hồi phiên của máy này, không cần access token; gọi lại vẫn thành công', async () => {
      const here = await login();
      const otherDevice = await login();
      for (let i = 0; i < 3; i++) {
        const res = await logout({ refreshToken: here.refreshToken });
        expect([res.status, res.body]).toEqual([201, DONE]);
      }
      await refused(here.refreshToken);
      await refresh(otherDevice.refreshToken);
      // Access token đang có dùng được tới khi hết hạn (tối đa 1 giờ).
      await http()
        .get(`/users/${userId}`)
        .set('Authorization', `Bearer ${here.accessToken}`)
        .expect(200);
    });

    it('token cũ của phiên cũng đăng xuất được phiên', async () => {
      const first = (await login()).refreshToken;
      const second = await refresh(first);
      await logout({ refreshToken: first }).expect(201);
      await refused(second);
    });

    it('token kiểu cũ: đăng xuất rồi thì không làm mới được nữa; database chỉ lưu hash', async () => {
      const old = legacyToken();
      await logout({ refreshToken: old }).expect(201);
      await logout({ refreshToken: old }).expect(201);
      await refused(old);
      const all = await sessions.find().lean();
      expect(all).toHaveLength(1);
      expect(all[0]._id).toBe(createHash('sha256').update(old).digest('hex'));
      expect(all[0].expiresAt.getTime()).toBe(claims(old).exp * 1000);
    });

    it('token hỏng hoặc hết hạn: vẫn thành công; thiếu refreshToken: 400', async () => {
      expect((await logout({ refreshToken: 'abc' }).expect(201)).body).toEqual(
        DONE,
      );
      // Access token không thay được refresh token.
      const { accessToken, refreshToken } = await login();
      await logout({ refreshToken: accessToken }).expect(201);
      await refresh(refreshToken);
      await logout({ refreshToken: legacyToken('-1s') }).expect(201);
      await logout({}).expect(400);
    });

    it('gỡ push token gửi kèm, không gỡ được của người khác', async () => {
      const mine = 'ExponentPushToken[may-nay]';
      const theirs = 'ExponentPushToken[nguoi-khac]';
      await pushTokens.create([
        { token: mine, userId: new Types.ObjectId(userId), platform: 'ios' },
        { token: theirs, userId: new Types.ObjectId(otherId), platform: 'ios' },
      ]);
      const { refreshToken } = await login();
      await logout({ refreshToken: 'abc', pushToken: mine }).expect(201);
      expect(await pushTokens.countDocuments()).toBe(2);
      await logout({ refreshToken, pushToken: theirs }).expect(201);
      expect(await pushTokens.countDocuments()).toBe(2);
      await logout({ refreshToken, pushToken: mine }).expect(201);
      expect((await pushTokens.find().lean()).map((t) => t.token)).toEqual([
        theirs,
      ]);

      // Máy để lâu, refresh token đã hết hạn: vẫn gỡ được push.
      await pushTokens.create({
        token: mine,
        userId: new Types.ObjectId(userId),
        platform: 'ios',
      });
      await logout({
        refreshToken: legacyToken('-1s'),
        pushToken: mine,
      }).expect(201);
      expect(await pushTokens.countDocuments({ token: mine })).toBe(0);
    });
  });

  describe('cắt phiên ngay như trước', () => {
    it('đăng xuất mọi thiết bị: token kiểu mới của mọi phiên hết dùng', async () => {
      const a = await login();
      const b = await login();
      await http()
        .post('/auth/logout-all')
        .set('Authorization', `Bearer ${a.accessToken}`)
        .expect(201);
      for (const t of [a, b]) {
        await refused(t.refreshToken);
        await http()
          .get(`/users/${userId}`)
          .set('Authorization', `Bearer ${t.accessToken}`)
          .expect(401);
      }
    });

    it('tài khoản bị khoá: cả access token lẫn refresh token hết dùng ngay', async () => {
      const t = await login();
      await users.updateOne({ _id: userId }, { status: UserStatus.Locked });
      await send(t.refreshToken).expect(401);
      await http()
        .get(`/users/${userId}`)
        .set('Authorization', `Bearer ${t.accessToken}`)
        .expect(401);
    });

    it('tự đổi mật khẩu: phiên cũ hết dùng, token trả về dùng tiếp được', async () => {
      const before = await login();
      const res = await http()
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${before.accessToken}`)
        .send({ currentPassword: PASSWORD, newPassword: 'MoiMoi123' })
        .expect(201);
      await refused(before.refreshToken);
      await refresh(await refresh((res.body as Tokens).refreshToken));
      await users.updateOne(
        { _id: userId },
        { passwordHash: await bcrypt.hash(PASSWORD, 10) },
      );
    });
  });

  it('database lỗi lúc làm mới: 500 chứ không phải 401, để app không đăng xuất người dùng', async () => {
    const { refreshToken } = await login();
    const spy = jest
      .spyOn(app.get(RefreshSessionsService), 'rotate')
      .mockRejectedValueOnce(new Error('mất kết nối'));
    await send(refreshToken).expect(500);
    spy.mockRestore();
    await refresh(refreshToken);
  });
});
