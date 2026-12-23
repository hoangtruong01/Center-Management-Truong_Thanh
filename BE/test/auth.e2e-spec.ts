import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { getModelToken } from '@nestjs/mongoose';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { ApprovalRequest } from '../src/approvals/schemas/approval-request.schema';

describe('Auth API (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    const uri = mongo.getUri();
    process.env.MONGODB_URI = uri;
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.JWT_EXPIRES_IN = '15m';
    process.env.REFRESH_EXPIRES_IN = '7d';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    await app.init();

    // Seed test users
    const userModel = app.get<typeof mongoose.Model<UserDocument>>(
      getModelToken(User.name),
    );

    const password = 'Test123!';
    await userModel.create([
      {
        name: 'Active User',
        email: 'active@auth-test.com',
        passwordHash: await bcrypt.hash(password, 10),
        role: UserRole.Student,
        status: UserStatus.Active,
      },
      {
        name: 'Pending User',
        email: 'pending@auth-test.com',
        passwordHash: await bcrypt.hash(password, 10),
        role: UserRole.Student,
        status: UserStatus.Pending,
      },
      {
        name: 'Inactive User',
        email: 'inactive@auth-test.com',
        passwordHash: await bcrypt.hash(password, 10),
        role: UserRole.Student,
        status: UserStatus.Locked,
      },
    ]);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('POST /auth/login', () => {
    it('should login with valid credentials', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'active@auth-test.com',
          password: 'Test123!',
        })
        .expect(201);

      expect(res.body.accessToken).toBeDefined();
      expect(res.body.refreshToken).toBeDefined();
      expect(res.body.user).toBeDefined();
      expect(res.body.user.email).toBe('active@auth-test.com');
      expect(res.body.user.passwordHash).toBeUndefined();
    });

    it('should reject wrong password', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'active@auth-test.com',
          password: 'WrongPassword',
        })
        .expect(401);
    });

    it('should reject non-existent email', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'nonexistent@auth-test.com',
          password: 'Test123!',
        })
        .expect(401);
    });

    it('should reject pending user', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'pending@auth-test.com',
          password: 'Test123!',
        })
        .expect(401); // Auth service returns 401 Unauthorized for non-active users
    });

    it('should reject locked user', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'inactive@auth-test.com',
          password: 'Test123!',
        })
        .expect(401);
    });
  });

  describe('POST /auth/refresh', () => {
    let refreshToken: string;

    beforeAll(async () => {
      const res = await request(app.getHttpServer()).post('/auth/login').send({
        email: 'active@auth-test.com',
        password: 'Test123!',
      });
      refreshToken = res.body.refreshToken;
    });

    it('should refresh tokens with valid refresh token', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken })
        .expect(201);

      expect(res.body.accessToken).toBeDefined();
      expect(res.body.refreshToken).toBeDefined();
    });

    it('should reject invalid refresh token', async () => {
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken: 'invalid-token' })
        .expect(401);
    });
  });

  describe('Protected routes', () => {
    let accessToken: string;

    beforeAll(async () => {
      const res = await request(app.getHttpServer()).post('/auth/login').send({
        email: 'active@auth-test.com',
        password: 'Test123!',
      });
      accessToken = res.body.accessToken;
    });

    it('should access protected route with valid token', async () => {
      await request(app.getHttpServer())
        .get('/classes')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
    });

    it('should reject request without token', async () => {
      await request(app.getHttpServer()).get('/classes').expect(401);
    });

    it('should reject request with invalid token', async () => {
      await request(app.getHttpServer())
        .get('/classes')
        .set('Authorization', 'Bearer invalid-token')
        .expect(401);
    });

    it('should reject request with malformed authorization', async () => {
      await request(app.getHttpServer())
        .get('/classes')
        .set('Authorization', 'InvalidFormat')
        .expect(401);
    });
  });

  describe('POST /auth/change-password', () => {
    let accessToken: string;
    let userModel: any;

    beforeAll(async () => {
      userModel = app.get<typeof mongoose.Model<UserDocument>>(
        getModelToken(User.name),
      );
    });

    it('should return mustChangePassword=true on login for user requiring password change', async () => {
      // Create user with mustChangePassword = true
      const password = '123456789';
      await userModel.create({
        name: 'Must Change Password User 1',
        email: 'mustchange1@auth-test.com',
        passwordHash: await bcrypt.hash(password, 10),
        role: UserRole.Student,
        status: UserStatus.Active,
        mustChangePassword: true,
      });

      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'mustchange1@auth-test.com',
          password: '123456789',
        })
        .expect(201);

      expect(res.body.mustChangePassword).toBe(true);
    });

    it('should change password successfully and then login with new password', async () => {
      // Create user with mustChangePassword = true
      const password = '123456789';
      await userModel.create({
        name: 'Must Change Password User 2',
        email: 'mustchange2@auth-test.com',
        passwordHash: await bcrypt.hash(password, 10),
        role: UserRole.Student,
        status: UserStatus.Active,
        mustChangePassword: true,
      });

      // Login to get token
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'mustchange2@auth-test.com',
          password: '123456789',
        });
      accessToken = loginRes.body.accessToken;

      // Change password
      const changeRes = await request(app.getHttpServer())
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          newPassword: 'NewPassword123!',
        })
        .expect(201);

      expect(changeRes.body.message).toBe('Đổi mật khẩu thành công');

      // Login with new password
      const newLoginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'mustchange2@auth-test.com',
          password: 'NewPassword123!',
        })
        .expect(201);

      expect(newLoginRes.body.accessToken).toBeDefined();
      expect(newLoginRes.body.mustChangePassword).toBe(false);

      // Old password should not work
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'mustchange2@auth-test.com',
          password: '123456789',
        })
        .expect(401);
    });

    it('should reject change password without token', async () => {
      await request(app.getHttpServer())
        .post('/auth/change-password')
        .send({
          newPassword: 'AnotherPassword123!',
        })
        .expect(401);
    });

    it('should reject change password with password too short', async () => {
      // Create user and login
      const password = '123456789';
      await userModel.create({
        name: 'Must Change Password User 3',
        email: 'mustchange3@auth-test.com',
        passwordHash: await bcrypt.hash(password, 10),
        role: UserRole.Student,
        status: UserStatus.Active,
        mustChangePassword: true,
      });

      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'mustchange3@auth-test.com',
          password: '123456789',
        });

      await request(app.getHttpServer())
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`)
        .send({
          newPassword: '12345',
        })
        .expect(400);
    });
  });

  // ===== SEC-04 Đợt 0: G3-4, G3-5, G3-9, G3-V2 =====
  describe('SEC: đăng ký công khai chờ duyệt (G3-5, G3-9)', () => {
    it('tạo tài khoản pending, không cấp token, không đăng nhập được', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          name: 'Self Register',
          email: 'Self.Register@auth-test.com',
          password: 'Register123!',
        })
        .expect(201);

      expect(res.body.status).toBe(UserStatus.Pending);
      expect(res.body.accessToken).toBeUndefined();
      expect(res.body.refreshToken).toBeUndefined();
      expect(res.body.user).toBeUndefined();

      const userModel = app.get<typeof mongoose.Model<UserDocument>>(
        getModelToken(User.name),
      );
      const saved = (await userModel
        .findOne({ email: 'self.register@auth-test.com' })
        .lean()) as { _id?: unknown; status?: string; role?: string } | null;
      expect(saved?.status).toBe(UserStatus.Pending);
      expect(saved?.role).toBe(UserRole.Student);

      const approvalModel = app.get<typeof mongoose.Model<any>>(
        getModelToken(ApprovalRequest.name),
      );
      const pending = await approvalModel
        .findOne({ userId: String(saved?._id), type: 'register' })
        .lean();
      expect(pending).toBeTruthy();

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'self.register@auth-test.com', password: 'Register123!' })
        .expect(401);
    });

    it('email đã tồn tại vẫn trả cùng câu trả lời, không tạo thêm', async () => {
      const first = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          name: 'Dup',
          email: 'active@auth-test.com',
          password: 'Register123!',
        })
        .expect(201);
      expect(first.body.status).toBe(UserStatus.Pending);

      // Tài khoản thật không bị đổi
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'active@auth-test.com', password: 'Test123!' })
        .expect(201);
    });

    it('từ chối branchId không phải ObjectId', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          name: 'Bad Branch',
          email: 'bad-branch@auth-test.com',
          password: 'Register123!',
          branchId: 'ALL',
        })
        .expect(400);
    });
  });

  describe('SEC: buộc đổi mật khẩu mặc định (G3-4)', () => {
    let userModel: mongoose.Model<UserDocument>;

    beforeAll(() => {
      userModel = app.get<typeof mongoose.Model<UserDocument>>(
        getModelToken(User.name),
      );
    });

    const login = async (email: string, password: string) => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(201);
      return res.body.accessToken as string;
    };

    it('chặn mọi route trừ change-password khi còn cờ, mở lại sau khi đổi', async () => {
      await userModel.create({
        name: 'Must Change 4',
        email: 'mustchange4@auth-test.com',
        passwordHash: await bcrypt.hash('123456789', 10),
        role: UserRole.Student,
        status: UserStatus.Active,
        mustChangePassword: true,
      });
      const token = await login('mustchange4@auth-test.com', '123456789');

      const blocked = await request(app.getHttpServer())
        .get('/classes')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
      expect(blocked.body.code).toBe('MUST_CHANGE_PASSWORD');

      // Không được giữ nguyên mật khẩu mặc định
      await request(app.getHttpServer())
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${token}`)
        .send({ newPassword: '123456789' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${token}`)
        .send({ newPassword: 'Changed123!' })
        .expect(201);

      // Cùng token, cờ đã tắt: dùng lại được
      await request(app.getHttpServer())
        .get('/classes')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
    });

    it('đổi mật khẩu bình thường phải nhập đúng mật khẩu hiện tại', async () => {
      await userModel.create({
        name: 'Normal Change',
        email: 'normalchange@auth-test.com',
        passwordHash: await bcrypt.hash('Current123!', 10),
        role: UserRole.Parent,
        status: UserStatus.Active,
        mustChangePassword: false,
      });
      const token = await login('normalchange@auth-test.com', 'Current123!');

      await request(app.getHttpServer())
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${token}`)
        .send({ newPassword: 'Hijacked123!' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPassword: 'Wrong123!', newPassword: 'Hijacked123!' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPassword: 'Current123!', newPassword: 'Next123!' })
        .expect(201);

      await login('normalchange@auth-test.com', 'Next123!');
    });
  });

  describe('SEC: token của tài khoản bị khoá không còn dùng được', () => {
    it('access token và refresh token bị từ chối sau khi khoá', async () => {
      const userModel = app.get<typeof mongoose.Model<UserDocument>>(
        getModelToken(User.name),
      );
      await userModel.create({
        name: 'Soon Locked',
        email: 'soonlocked@auth-test.com',
        passwordHash: await bcrypt.hash('Locked123!', 10),
        role: UserRole.Student,
        status: UserStatus.Active,
      });
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'soonlocked@auth-test.com', password: 'Locked123!' })
        .expect(201);

      await request(app.getHttpServer())
        .get('/classes')
        .set('Authorization', `Bearer ${res.body.accessToken}`)
        .expect(200);

      await userModel.updateOne(
        { email: 'soonlocked@auth-test.com' },
        { $set: { status: UserStatus.Locked } },
      );

      await request(app.getHttpServer())
        .get('/classes')
        .set('Authorization', `Bearer ${res.body.accessToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken: res.body.refreshToken })
        .expect(401);
    });
  });
});
