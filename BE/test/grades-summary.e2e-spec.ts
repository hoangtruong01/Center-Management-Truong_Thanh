import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { AppValidationPipe } from '../src/common/validation';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import {
  ClassEntity,
  ClassDocument,
} from '../src/classes/schemas/class.schema';
import { Grade, GradeDocument } from '../src/grades/schemas/grade.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * LRN-02: GET /grades/student/:id/summary là nguồn duy nhất của điểm trung bình và hạng.
 *
 * Lớp Toán (GV A): An, Bình, Chi, Dũng, Giang và một tài khoản đã xoá còn id trong lớp.
 * Lớp Văn (GV B): An, Bình. Lớp Lý cũ (GV A): không còn ai, An từng học.
 * Én từng học lớp Toán, đã rời; Phong chưa vào lớp nào.
 */
describe('Tổng hợp điểm của học sinh (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const PASSWORD = 'Test123!';
  const oid = (key: string) => new Types.ObjectId(ids[key]);

  const get = (who: string, path: string) =>
    request(app.getHttpServer())
      .get(path)
      .set({ Authorization: `Bearer ${tokens[who]}` });
  const summary = (who: string, student: string) =>
    get(who, `/grades/student/${ids[student]}/summary`);
  const inClass = (
    body: { byClass: Array<{ classId: string }> },
    key: string,
  ) => body.byClass.find((c) => c.classId === ids[key]);

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.JWT_EXPIRES_IN = '15m';
    process.env.REFRESH_EXPIRES_IN = '7d';

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const classes = app.get<Model<ClassDocument>>(
      getModelToken(ClassEntity.name),
    );
    const grades = app.get<Model<GradeDocument>>(getModelToken(Grade.name));

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const branchId = new Types.ObjectId();
    const add = async (key: string, role: UserRole, extra: object = {}) => {
      const user = await users.create({
        name: key,
        email: `${key}@summary-test.com`,
        passwordHash,
        role,
        status: UserStatus.Active,
        branchId,
        ...extra,
      });
      ids[key] = user._id.toString();
    };
    await add('admin', UserRole.Admin);
    await add('gvA', UserRole.Teacher);
    await add('gvB', UserRole.Teacher);
    for (const key of ['an', 'binh', 'chi', 'dung', 'giang', 'en', 'phong']) {
      await add(key, UserRole.Student);
    }
    await add('phuHuynhAn', UserRole.Parent, { childrenIds: [oid('an')] });
    ids.daXoa = new Types.ObjectId().toString();

    const addClass = async (
      key: string,
      teacher: string,
      students: string[],
    ) => {
      const cls = await classes.create({
        name: key,
        teacherId: oid(teacher),
        studentIds: students.map(oid),
      });
      ids[key] = cls._id.toString();
    };
    await addClass('toan', 'gvA', [
      'an',
      'binh',
      'chi',
      'dung',
      'giang',
      'daXoa',
    ]);
    await addClass('van', 'gvB', ['an', 'binh']);
    await addClass('lyCu', 'gvA', []);

    const grade = (
      student: string,
      cls: string,
      score: number,
      maxScore = 10,
    ) => ({
      studentId: oid(student),
      classId: oid(cls),
      score,
      maxScore,
      type: 'manual',
      gradedBy: oid('admin'),
      gradedAt: new Date(),
    });
    await grades.create([
      grade('an', 'toan', 8.35),
      grade('binh', 'toan', 8.35),
      grade('chi', 'toan', 9),
      grade('giang', 'toan', 2),
      grade('en', 'toan', 10),
      grade('daXoa', 'toan', 10),
      grade('an', 'van', 5),
      grade('an', 'van', 14, 20),
      grade('binh', 'van', 0),
      grade('an', 'lyCu', 1),
    ]);

    for (const key of [
      'admin',
      'gvA',
      'gvB',
      'an',
      'binh',
      'dung',
      'phong',
      'phuHuynhAn',
    ]) {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: `${key}@summary-test.com`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('con số', () => {
    it('đủ điểm TB chung, điểm TB, hạng và sĩ số từng lớp trong một lần gọi', async () => {
      const { body } = await summary('an', 'an').expect(200);

      // (8,35 + 5 + 14 + 1) / (10 + 10 + 20 + 10) = 56,7%
      expect(body).toEqual({
        average10: 5.7,
        averagePercent: 57,
        byClass: expect.any(Array),
      });
      expect(body.byClass).toHaveLength(3);
      // 8,35 làm tròn lên 8,4. Chi 9 điểm đứng trên; Én đã rời lớp và tài khoản đã xoá không tính.
      expect(inClass(body, 'toan')).toEqual({
        classId: ids.toan,
        average10: 8.4,
        rank: 2,
        classSize: 5,
      });
      expect(inClass(body, 'van')).toEqual({
        classId: ids.van,
        average10: 6.3,
        rank: 1,
        classSize: 2,
      });
      // Lớp đã rời: còn điểm TB, không còn hạng và sĩ số.
      expect(inClass(body, 'lyCu')).toEqual({
        classId: ids.lyCu,
        average10: 1,
        rank: null,
        classSize: null,
      });
    });

    it('bằng điểm thì cùng hạng; điểm 0 thật vẫn là 0 và vẫn có hạng', async () => {
      const { body } = await summary('binh', 'binh').expect(200);
      expect(inClass(body, 'toan')).toMatchObject({ average10: 8.4, rank: 2 });
      expect(inClass(body, 'van')).toMatchObject({ average10: 0, rank: 2 });
    });

    it('trong lớp nhưng chưa có điểm: null, không phải 0', async () => {
      const { body } = await summary('dung', 'dung').expect(200);
      expect(body).toEqual({
        average10: null,
        averagePercent: null,
        byClass: [
          { classId: ids.toan, average10: null, rank: null, classSize: 5 },
        ],
      });
    });

    it('chưa vào lớp nào: danh sách rỗng', async () => {
      const { body } = await summary('phong', 'phong').expect(200);
      expect(body).toEqual({
        average10: null,
        averagePercent: null,
        byClass: [],
      });
    });

    it('/ranking: chỉ HS đang học đã có điểm, bằng điểm cùng hạng, người sau nhảy hạng', async () => {
      const toan = await get('gvA', `/grades/class/${ids.toan}/ranking`).expect(
        200,
      );
      expect(
        toan.body.map((r: Record<string, unknown>) => [
          r.rank,
          r.studentName,
          r.averageScore,
        ]),
      ).toEqual([
        [1, 'chi', 9],
        [2, 'an', 8.4],
        [2, 'binh', 8.4],
        [4, 'giang', 2],
      ]);
      // Dũng chưa có điểm, Én đã rời lớp, tài khoản đã xoá: không có tên.
      expect(Object.keys(toan.body[0]).sort()).toEqual([
        'averageScore',
        'rank',
        'studentId',
        'studentName',
        'totalGrades',
      ]);
      // Điểm 0 thật vẫn có hạng.
      const van = await get('binh', `/grades/class/${ids.van}/ranking`).expect(
        200,
      );
      expect(van.body).toEqual([
        { rank: 1, studentName: 'an', averageScore: 6.3, isMe: false },
        { rank: 2, studentName: 'binh', averageScore: 0, isMe: true },
      ]);
    });

    it('/rank: chưa có điểm hoặc đã rời lớp thì rank null, totalStudents vẫn là sĩ số', async () => {
      const none = {
        rank: null,
        totalStudents: 5,
        averageScore: 0,
        totalGrades: 0,
      };
      const rank = (who: string, student: string) =>
        get(who, `/grades/student/${ids[student]}/class/${ids.toan}/rank`);
      expect((await rank('dung', 'dung').expect(200)).body).toEqual(none);
      expect((await rank('admin', 'en').expect(200)).body).toEqual(none);
      expect((await rank('an', 'an').expect(200)).body).toEqual({
        rank: 2,
        totalStudents: 5,
        averageScore: 8.4,
        totalGrades: 1,
      });
    });

    it('/summary, /rank và /ranking ra cùng một hạng', async () => {
      for (const student of ['an', 'binh', 'dung']) {
        const { body } = await summary('admin', student).expect(200);
        for (const cls of ['toan', 'van']) {
          const own = inClass(body, cls) as unknown as {
            rank: number | null;
            classSize: number;
          };
          if (!own) continue;
          const rank = await get(
            'admin',
            `/grades/student/${ids[student]}/class/${ids[cls]}/rank`,
          ).expect(200);
          expect([rank.body.rank, rank.body.totalStudents]).toEqual([
            own.rank,
            own.classSize,
          ]);
          const ranking = await get(
            'admin',
            `/grades/class/${ids[cls]}/ranking`,
          ).expect(200);
          const row = ranking.body.find(
            (r: { studentId: string }) => r.studentId === ids[student],
          );
          expect(row?.rank ?? null).toBe(own.rank);
        }
      }
    });

    it('/stats giữ nguyên cách tính cũ', async () => {
      const stats = await get('an', `/grades/student/${ids.an}/stats`).expect(
        200,
      );
      expect(stats.body).toEqual({
        totalGrades: 4,
        averageScore: 57,
        totalPoints: 28.35,
        maxPossiblePoints: 50,
      });
      const rank = await get(
        'an',
        `/grades/student/${ids.an}/class/${ids.van}/rank`,
      ).expect(200);
      expect(rank.body).toEqual({
        rank: 1,
        totalStudents: 2,
        averageScore: 6.3,
        totalGrades: 2,
      });
    });
  });

  describe('bảng xếp hạng làm tròn cùng quy ước với /summary', () => {
    const branchId = new Types.ObjectId();
    // Điểm trên 100. Sát: 8,346 mà làm tròn hai lần (8,35 rồi 8,4) thì lệch với /summary.
    const SCORES = { cao1: 83.7, cao2: 83.7, sat: 83.46, thap: 83.1 };
    const EXPECTED = [
      [1, 'cao1', 8.4],
      [1, 'cao2', 8.4],
      [3, 'sat', 8.3],
      [4, 'thap', 8.3], // cùng hiện 8,3 nhưng vẫn khác hạng
    ];
    type Row = {
      rank: number;
      studentId: string;
      studentName: string;
      averageScore: number;
    };
    const shown = (rows: Row[]) =>
      rows
        .map((r) => [r.rank, r.studentName, r.averageScore])
        .sort((a, b) => String(a[1]).localeCompare(String(b[1])));

    beforeAll(async () => {
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      for (const name of Object.keys(SCORES)) {
        const user = await users.create({
          name,
          email: `${name}@summary-test.com`,
          passwordHash: 'x',
          role: UserRole.Student,
          status: UserStatus.Active,
          branchId,
        });
        ids[name] = user._id.toString();
      }
      const cls = await app
        .get<Model<ClassDocument>>(getModelToken(ClassEntity.name))
        .create({
          name: 'hoa',
          teacherId: oid('gvB'),
          studentIds: Object.keys(SCORES).map(oid),
        });
      ids.hoa = cls._id.toString();
      await app.get<Model<GradeDocument>>(getModelToken(Grade.name)).create(
        Object.entries(SCORES).map(([name, score]) => ({
          studentId: oid(name),
          classId: cls._id,
          score,
          maxScore: 100,
          type: 'manual',
          gradedBy: oid('admin'),
          gradedAt: new Date(),
        })),
      );
    });

    it('bảng của lớp, bảng chung và /rank ra đúng số của /summary; hạng tính trước khi làm tròn', async () => {
      const ranking = await get(
        'admin',
        `/grades/class/${ids.hoa}/ranking`,
      ).expect(200);
      const board = await get(
        'admin',
        `/grades/leaderboard?branchId=${branchId.toString()}`,
      ).expect(200);
      expect(shown(ranking.body)).toEqual(EXPECTED);
      expect(shown(board.body.score)).toEqual(EXPECTED);
      // Thứ tự dòng cũng theo hạng.
      for (const rows of [ranking.body, board.body.score] as Row[][]) {
        expect(rows.map((r) => r.rank)).toEqual([1, 1, 3, 4]);
      }

      for (const row of ranking.body as Row[]) {
        const { body } = await summary('admin', row.studentName).expect(200);
        const rank = await get(
          'admin',
          `/grades/student/${row.studentId}/class/${ids.hoa}/rank`,
        ).expect(200);
        expect(body.average10).toBe(row.averageScore);
        expect(inClass(body, 'hoa')).toMatchObject({
          average10: row.averageScore,
          rank: row.rank,
        });
        expect(rank.body).toMatchObject({
          averageScore: row.averageScore,
          rank: row.rank,
        });
      }
    });

    it('điểm trung bình chung tính từ số gốc: 83,49% là 8,3, không phải 8,4 như khi cộng số đã làm tròn', async () => {
      const paths = [
        `/grades/leaderboard?branchId=${branchId.toString()}`,
        `/grades/leaderboard/teacher?classId=${ids.hoa}`,
      ];
      const [all, ofClass] = [
        await get('admin', paths[0]).expect(200),
        await get('gvB', paths[1]).expect(200),
      ];
      expect(all.body.summary.averageScore).toBe(8.3);
      expect(ofClass.body.summary.averageScore).toBe(8.3);
      expect(shown(ofClass.body.score)).toEqual(EXPECTED);
    });
  });

  describe('quyền', () => {
    it('phụ huynh thấy đúng như con thấy; học sinh khác => 404', async () => {
      const own = await summary('an', 'an').expect(200);
      const parent = await summary('phuHuynhAn', 'an').expect(200);
      expect(parent.body).toEqual(own.body);
      await summary('phuHuynhAn', 'binh').expect(404);
      await summary('an', 'binh').expect(404);
    });

    it('admin thấy đủ các lớp', async () => {
      const own = await summary('an', 'an').expect(200);
      const admin = await summary('admin', 'an').expect(200);
      expect(admin.body).toEqual(own.body);
    });

    it('giáo viên chỉ thấy và chỉ tính lớp mình dạy; không dạy => 404', async () => {
      const a = await summary('gvA', 'an').expect(200);
      expect(
        a.body.byClass.map((c: { classId: string }) => c.classId).sort(),
      ).toEqual([ids.toan, ids.lyCu].sort());
      // (8,35 + 1) / 20 = 46,75%
      expect(a.body).toMatchObject({ average10: 4.7, averagePercent: 47 });

      const b = await summary('gvB', 'an').expect(200);
      expect(b.body).toEqual({
        average10: 6.3,
        averagePercent: 63,
        byClass: [{ classId: ids.van, average10: 6.3, rank: 1, classSize: 2 }],
      });

      await summary('gvB', 'chi').expect(404);
      await summary('gvA', 'phong').expect(404);
    });

    it('chưa đăng nhập => 401; id sai => 404', async () => {
      await request(app.getHttpServer())
        .get(`/grades/student/${ids.an}/summary`)
        .expect(401);
      await get('admin', '/grades/student/abc/summary').expect(404);
    });
  });
});
