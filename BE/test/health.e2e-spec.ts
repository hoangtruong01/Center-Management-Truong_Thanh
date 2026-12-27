/**
 * PLT-07: GET /health. App nối database qua một cổng trung gian để giả lập database treo và mất kết nối.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { AddressInfo, Server, Socket, connect, createServer } from 'net';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { DB_PING_TIMEOUT_MS } from '../src/health/health.controller';

describe('GET /health (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let relay: Server;
  const sockets = new Set<Socket>();
  const commitBefore = process.env.RENDER_GIT_COMMIT;
  const health = () => request(app.getHttpServer()).get('/health');

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    const { port } = new URL(mongo.getUri());
    relay = createServer((client) => {
      const db = connect(Number(port), '127.0.0.1');
      for (const socket of [client, db]) {
        sockets.add(socket);
        socket.on('error', () => {});
        socket.on('close', () => sockets.delete(socket));
      }
      client.pipe(db).pipe(client);
    });
    await new Promise<void>((done) => relay.listen(0, '127.0.0.1', done));
    process.env.MONGODB_URI = `mongodb://127.0.0.1:${(relay.address() as AddressInfo).port}/health?directConnection=true`;
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication();
    await app.init();
  });
  afterEach(() => {
    delete process.env.RENDER_GIT_COMMIT;
  });
  afterAll(async () => {
    if (commitBefore) process.env.RENDER_GIT_COMMIT = commitBefore;
    if (app) await app.close();
    sockets.forEach((socket) => socket.destroy());
    relay?.close();
    if (mongo) await mongo.stop();
  });

  it('không cần đăng nhập; trả đúng status và 7 ký tự đầu của commit', async () => {
    process.env.RENDER_GIT_COMMIT = 'c52d720a1b2c3d4e5f60718293a4b5c6d7e8f901';
    const res = await health().expect(200);
    expect(res.body).toEqual({ status: 'ok', commit: 'c52d720' });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it.each([undefined, '', 'abc', 'main', 'mongodb://user:pass@host'])(
    'RENDER_GIT_COMMIT = %p: commit null',
    async (value) => {
      if (value !== undefined) process.env.RENDER_GIT_COMMIT = value;
      const res = await health().expect(200);
      expect(res.body).toEqual({ status: 'ok', commit: null });
    },
  );

  it('database treo: 503 sau thời gian giới hạn, hết treo thì lại 200', async () => {
    process.env.RENDER_GIT_COMMIT = 'c52d720a1b2c3d4e5f60718293a4b5c6d7e8f901';
    sockets.forEach((socket) => socket.pause());
    const started = Date.now();
    const res = await health().expect(503);
    const took = Date.now() - started;
    expect(res.body).toEqual({ status: 'unavailable', commit: 'c52d720' });
    expect(took).toBeGreaterThanOrEqual(DB_PING_TIMEOUT_MS - 50);
    expect(took).toBeLessThan(DB_PING_TIMEOUT_MS + 1_500);

    sockets.forEach((socket) => socket.resume());
    await health().expect(200);
  });

  it('mất kết nối database: 503, không lộ địa chỉ hay nội dung lỗi', async () => {
    relay.close();
    sockets.forEach((socket) => socket.destroy());
    const started = Date.now();
    const res = await health().expect(503);
    expect(res.body).toEqual({ status: 'unavailable', commit: null });
    expect(Date.now() - started).toBeLessThan(DB_PING_TIMEOUT_MS + 1_500);
  });
});
