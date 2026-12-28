import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';

type Row = { name: string; value: number };

/** Biểu đồ "Phân bổ học sinh theo môn" ở Tổng quan quản trị. */
describe('Học sinh theo môn (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let connection: Connection;
  let token: string;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    connection = app.get<Connection>(getConnectionToken());
    await connection.db!.collection('users').insertOne({
      name: 'admin',
      email: 'admin@mon.test',
      role: 'admin',
      status: 'active',
      passwordHash: await bcrypt.hash('Test123!', 4),
    });
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@mon.test', password: 'Test123!' })
      .expect(201);
    token = (res.body as { accessToken: string }).accessToken;
  }, 60000);

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  /** Mỗi phần tử là một lớp: [môn, số học sinh]. */
  const chart = async (classes: Array<[string | undefined, number]>) => {
    const col = connection.db!.collection('classentities');
    await col.deleteMany({});
    if (classes.length > 0) {
      await col.insertMany(
        classes.map(([subject, size], i) => ({
          name: `Lớp ${i}`,
          status: 'active',
          studentIds: Array.from({ length: size }, () => new Types.ObjectId()),
          ...(subject === undefined ? {} : { subject }),
        })),
      );
    }
    const res = await request(app.getHttpServer())
      .get('/admin/stats/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return (res.body as { studentsBySubject: Row[] }).studentsBySubject.map(
      (r) => [r.name, r.value],
    );
  };

  const FIVE: Array<[string, number]> = [
    ['Toán', 6],
    ['Tiếng Anh', 5],
    ['Vật lý', 4],
    ['Ngữ văn', 3],
    ['Hóa học', 2],
  ];

  it('1 môn: chỉ một dòng', async () => {
    expect(await chart([['Toán', 3]])).toEqual([['Toán', 3]]);
  });

  it('5 môn: hiện hết tên môn, không có "Khác"', async () => {
    expect(await chart(FIVE)).toEqual(FIVE);
  });

  it('6 môn: giữ 4 môn đông nhất, còn lại gộp thành "Khác"', async () => {
    expect(await chart([...FIVE, ['Sinh học', 1]])).toEqual([
      ...FIVE.slice(0, 4),
      ['Khác', 3],
    ]);
  });

  it('lớp lưu mã môn cũ được cộng vào môn cùng tên', async () => {
    expect(await chart([...FIVE, ['math', 1], ['english', 4]])).toEqual([
      ['Tiếng Anh', 9],
      ['Toán', 7],
      ...FIVE.slice(2),
    ]);
  });

  it('lớp chưa có môn đông nhất vẫn chỉ có một dòng "Khác" ở cuối', async () => {
    expect(await chart([...FIVE, [undefined, 9], ['other', 1]])).toEqual([
      ...FIVE.slice(0, 4),
      ['Khác', 12],
    ]);
  });
});
