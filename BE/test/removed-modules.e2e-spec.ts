/**
 * DAT-02: GoalsModule và TuitionModule đã gỡ khỏi AppModule (lộ dữ liệu, không client nào gọi).
 * Mọi route cũ của hai module phải trả 404, kể cả khi đăng nhập admin.
 * Code vẫn nằm ở src/goals, src/tuition; dữ liệu goals/invoices giữ nguyên.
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
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

describe('DAT-02: Goals và Tuition đã gỡ (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let adminToken: string;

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
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    const users: Model<UserDocument> = app.get(getModelToken(User.name));
    await users.create({
      name: 'Admin',
      email: 'admin@removed.test',
      passwordHash: await bcrypt.hash('Test123!', 10),
      role: UserRole.Admin,
      status: UserStatus.Active,
    });
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@removed.test', password: 'Test123!' });
    adminToken = login.body.accessToken;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  const id = '507f1f77bcf86cd799439011';
  const routes: Array<['get' | 'post' | 'patch', string]> = [
    ['get', '/goals'],
    ['post', '/goals'],
    ['patch', `/goals/${id}`],
    ['get', '/tuition'],
    ['post', '/tuition'],
    ['get', '/tuition/my'],
    ['get', '/tuition/my-children'],
    ['patch', `/tuition/${id}`],
  ];

  it.each(routes)('%s %s trả 404', async (method, path) => {
    const http = request(app.getHttpServer());
    await http[method](path)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(404);
  });
});
