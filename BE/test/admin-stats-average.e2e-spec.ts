import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';

/** Ô "Điểm TB toàn trường" ở Tổng quan quản trị phải bằng số của bảng xếp hạng. */
describe('Điểm trung bình toàn trường (e2e)', () => {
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
      email: 'admin@diemtb.test',
      role: 'admin',
      status: 'active',
      passwordHash: await bcrypt.hash('Test123!', 4),
    });
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@diemtb.test', password: 'Test123!' })
      .expect(201);
    token = (res.body as { accessToken: string }).accessToken;
  }, 60000);

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  type Exam = [score: number, maxScore: number];
  type Student = { exams: Exam[]; status?: string; branchId?: Types.ObjectId };

  const get = async (path: string) =>
    (
      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${token}`)
        .expect(200)
    ).body;

  /** Tạo lại học sinh và điểm, trả số ở Tổng quan và số ở bảng xếp hạng (tất cả cơ sở). */
  const averages = async (students: Student[], query = '') => {
    const users = connection.db!.collection('users');
    const grades = connection.db!.collection('grades');
    await users.deleteMany({ role: 'student' });
    await grades.deleteMany({});
    for (const [i, { exams, ...rest }] of students.entries()) {
      const { insertedId } = await users.insertOne({
        name: `HS ${i}`,
        email: `hs${i}@diemtb.test`,
        role: 'student',
        status: 'active',
        ...rest,
      });
      for (const [score, maxScore] of exams) {
        await grades.insertOne({
          studentId: insertedId,
          classId: new Types.ObjectId(),
          score,
          maxScore,
        });
      }
    }
    const overview = await get(`/admin/stats/overview${query}`);
    const board = await get('/grades/leaderboard');
    return [overview.averageScore, board.summary.averageScore];
  };

  it('chưa có điểm nào: 0', async () => {
    expect(await averages([{ exams: [] }])).toEqual([0, 0]);
  });

  it('tính theo điểm tối đa của bài: 14/20 là 7, không phải 14', async () => {
    expect(await averages([{ exams: [[14, 20]] }])).toEqual([7, 7]);
  });

  it('mỗi em tính một lần dù nhiều hay ít bài; em chưa có điểm không kéo số xuống', async () => {
    const many: Exam[] = Array.from({ length: 9 }, () => [10, 10]);
    // Em thứ nhất 10, em thứ hai 80/100 = 8 => 9. Trung bình mọi bài sẽ ra số khác.
    expect(
      await averages([{ exams: many }, { exams: [[80, 100]] }, { exams: [] }]),
    ).toEqual([9, 9]);
  });

  it('chỉ làm tròn một lần từ số gốc', async () => {
    // 83,49% là 8,3; cộng các số đã làm tròn sẽ ra 8,4.
    expect(
      await averages(
        [83.7, 83.7, 83.46, 83.1].map((score) => ({ exams: [[score, 100]] })),
      ),
    ).toEqual([8.3, 8.3]);
  });

  it('không tính tài khoản đã ngưng; lọc cơ sở không làm đổi số toàn trường', async () => {
    const [a, b] = [new Types.ObjectId(), new Types.ObjectId()];
    expect(
      await averages(
        [
          { exams: [[9, 10]], branchId: a },
          { exams: [[6, 10]], branchId: b },
          { exams: [[1, 10]], branchId: a, status: 'inactive' },
        ],
        `?branchId=${a.toString()}`,
      ),
    ).toEqual([7.5, 7.5]);
  });
});
