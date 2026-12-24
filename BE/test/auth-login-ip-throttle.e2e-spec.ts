/**
 * SEC-03 (3.3): /auth/login tối đa 30 lần/phút mỗi IP (ThrottlerGuard). File riêng vì
 * sau khi chặn, ThrottlerGuard giữ IP bị chặn hết ttl, làm hỏng các test khác cùng app.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { LOGIN_IP_LIMIT } from '../src/auth/auth.controller';

describe('POST /auth/login: giới hạn theo IP (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;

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
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it(`tối đa ${LOGIN_IP_LIMIT} lần/phút (ngoài môi trường test); lần kế tiếp 429 của ThrottlerGuard`, async () => {
    expect(LOGIN_IP_LIMIT).toBe(30);
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      for (let i = 0; i < LOGIN_IP_LIMIT; i++) {
        // Mỗi lần một email khác: không dính khoá theo email (5 lần / email).
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: `ip${i}@throttle.test`, password: 'SaiMatKhau1' })
          .expect(401);
      }
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'ip-last@throttle.test', password: 'SaiMatKhau1' });
      expect(res.status).toBe(429);
      expect(res.body.code).toBeUndefined(); // không phải khoá theo email
    } finally {
      process.env.NODE_ENV = env;
    }
  });
});
