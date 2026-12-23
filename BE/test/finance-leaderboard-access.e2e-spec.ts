import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/** Nhóm 2: tài chính lớp chỉ admin xem; leaderboard giới hạn limit và trả trường gọn. */
describe('Finance & leaderboard access (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const tokens: Record<string, string> = {};

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET ??= 'test-secret';
    process.env.REFRESH_JWT_SECRET ??= 'test-refresh';
    process.env.JWT_EXPIRES_IN ??= '15m';
    process.env.REFRESH_EXPIRES_IN ??= '7d';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();

    const userModel = app.get<typeof mongoose.Model<UserDocument>>(
      getModelToken(User.name),
    );
    const passwordHash = await bcrypt.hash('Test123!', 10);
    const roles = [
      UserRole.Admin,
      UserRole.Teacher,
      UserRole.Student,
      UserRole.Parent,
    ];
    await userModel.create(
      roles.map((role, i) => ({
        name: `${role} fl`,
        email: `${role}@fl-test.com`,
        passwordHash,
        role,
        status: UserStatus.Active,
        ...(role === UserRole.Student ? { studentCode: `HSFL${i}` } : {}),
      })),
    );
    for (const role of roles) {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: `${role}@fl-test.com`, password: 'Test123!' });
      tokens[role] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it.each([UserRole.Teacher, UserRole.Student, UserRole.Parent])(
    '%s không xem được /admin/finance/class-health',
    async (role) => {
      await request(app.getHttpServer())
        .get('/admin/finance/class-health')
        .set('Authorization', `Bearer ${tokens[role]}`)
        .expect(403);
    },
  );

  it('admin xem được /admin/finance/class-health', async () => {
    await request(app.getHttpServer())
      .get('/admin/finance/class-health')
      .set('Authorization', `Bearer ${tokens[UserRole.Admin]}`)
      .expect(200);
  });

  it('leaderboard nhận limit rất lớn mà không lỗi, chỉ trả trường cần thiết', async () => {
    const res = await request(app.getHttpServer())
      .get('/grades/leaderboard?limit=1000000')
      .set('Authorization', `Bearer ${tokens[UserRole.Student]}`)
      .expect(200);
    expect(res.body.score.length).toBeLessThanOrEqual(100);
    const allowed = new Set([
      'rank',
      'studentId',
      'studentName',
      'studentCode',
      'avatarUrl',
      'averageScore',
      'totalGrades',
      'className',
    ]);
    for (const item of res.body.score) {
      for (const key of Object.keys(item)) expect(allowed.has(key)).toBe(true);
      expect(item.email).toBeUndefined();
      expect(item.phone).toBeUndefined();
    }
  });

  it('leaderboard vẫn yêu cầu đăng nhập', async () => {
    await request(app.getHttpServer()).get('/grades/leaderboard').expect(401);
  });
});
