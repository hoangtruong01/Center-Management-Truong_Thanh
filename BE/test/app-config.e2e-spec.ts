/**
 * PLT-04: GET /app/config công khai, đọc từ biến môi trường, thiếu biến thì không chặn ai.
 */
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { AppModule } from '../src/app.module';

const KEYS = [
  'APP_MIN_VERSION_IOS',
  'APP_MIN_VERSION_ANDROID',
  'APP_LATEST_VERSION',
  'APP_STORE_URL_IOS',
  'APP_STORE_URL_ANDROID',
  'MAINTENANCE_MESSAGE',
] as const;

describe('PLT-04: GET /app/config (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const saved: Partial<Record<(typeof KEYS)[number], string>> = {};

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    for (const k of KEYS) saved[k] = process.env[k];
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    for (const k of KEYS) delete process.env[k];
  });

  afterAll(async () => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('thiếu biến môi trường: minAppVersion = "0.0.0", không bảo trì; không cần đăng nhập', async () => {
    const res = await request(app.getHttpServer()).get('/app/config').expect(200);
    expect(res.body).toEqual({
      minAppVersion: { ios: '0.0.0', android: '0.0.0' },
      latestAppVersion: null,
      storeUrl: { ios: null, android: null },
      maintenance: { enabled: false, message: null },
    });
    expect(res.headers['cache-control']).toContain('max-age=60');
  });

  it('trả đúng giá trị theo biến môi trường', async () => {
    process.env.APP_MIN_VERSION_IOS = '1.4.0';
    process.env.APP_MIN_VERSION_ANDROID = '1.3.2';
    process.env.APP_LATEST_VERSION = '1.5.0';
    process.env.APP_STORE_URL_IOS = 'https://apps.apple.com/app/id123';
    process.env.APP_STORE_URL_ANDROID =
      'https://play.google.com/store/apps/details?id=vn.truongthanh';
    process.env.MAINTENANCE_MESSAGE = '  Hệ thống bảo trì đến 22:00  ';
    const res = await request(app.getHttpServer()).get('/app/config').expect(200);
    expect(res.body).toEqual({
      minAppVersion: { ios: '1.4.0', android: '1.3.2' },
      latestAppVersion: '1.5.0',
      storeUrl: {
        ios: 'https://apps.apple.com/app/id123',
        android: 'https://play.google.com/store/apps/details?id=vn.truongthanh',
      },
      maintenance: { enabled: true, message: 'Hệ thống bảo trì đến 22:00' },
    });
  });

  it('giá trị sai dạng bị bỏ qua (phiên bản không x.y.z, link không https)', async () => {
    process.env.APP_MIN_VERSION_IOS = 'abc';
    process.env.APP_STORE_URL_ANDROID = 'http://example.com';
    process.env.APP_STORE_URL_IOS = 'javascript:alert(1)';
    const res = await request(app.getHttpServer()).get('/app/config').expect(200);
    expect(res.body.minAppVersion.ios).toBe('0.0.0');
    expect(res.body.storeUrl).toEqual({ ios: null, android: null });
  });
});
