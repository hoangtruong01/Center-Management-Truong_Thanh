import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import {
  ClassEntity,
  ClassDocument,
} from '../src/classes/schemas/class.schema';
import {
  Feedback,
  FeedbackDocument,
} from '../src/feedback/schemas/feedback.schema';
import {
  EvaluationPeriod,
  EvaluationPeriodDocument,
} from '../src/feedback/schemas/evaluation-period.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * BE-02 module feedback (G5b-6, G5b-7, G5b-8, G5b-9, G5b-V1, G5b-V2, quyết định (c)).
 * B1: GV A, GV B, HS 1..4, HS 6, PH 1. B2: GV C, HS 5.
 * Lớp 1 (B1, GV A): HS 1..4. Lớp 2 (B1, GV B): HS 1. Lớp 3 (B2, GV C): HS 5.
 * Lớp 4 (B1, GV A): HS 6, studentIds lưu dạng chuỗi cũ (G5b-9). Lớp 5 (B1, GV A): HS 3.
 * Đợt: open (mọi cơ sở), b2 (chỉ B2), closed, future, class2Only, teacherBOnly, draft.
 */
describe('Feedback access (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let feedbacks: Model<FeedbackDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const B1 = new Types.ObjectId();
  const B2 = new Types.ObjectId();
  const DAY = 24 * 60 * 60 * 1000;

  const PASSWORD = 'Test123!';
  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const oid = (k: string) => new Types.ObjectId(ids[k]);
  const submit = (who: string, body: Record<string, unknown>) =>
    http()
      .post('/feedback')
      .set(as(who))
      .send({ rating: 4, ...body });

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
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const classes = app.get<Model<ClassDocument>>(
      getModelToken(ClassEntity.name),
    );
    const periods = app.get<Model<EvaluationPeriodDocument>>(
      getModelToken(EvaluationPeriod.name),
    );
    feedbacks = app.get<Model<FeedbackDocument>>(getModelToken(Feedback.name));
    await feedbacks.init(); // đảm bảo unique index đã có

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (
      key: string,
      role: UserRole,
      extra: Record<string, unknown> = {},
    ) => ({
      name: key,
      email: `${key}@fb-test.com`,
      passwordHash,
      role,
      status: UserStatus.Active,
      branchId: B1,
      ...extra,
    });
    const created = await users.create([
      mk('admin', UserRole.Admin, { branchId: undefined }),
      mk('teacherA', UserRole.Teacher),
      mk('teacherB', UserRole.Teacher),
      mk('teacherC', UserRole.Teacher, { branchId: B2 }),
      mk('s1', UserRole.Student),
      mk('s2', UserRole.Student),
      mk('s3', UserRole.Student),
      mk('s4', UserRole.Student),
      mk('s5', UserRole.Student, { branchId: B2 }),
      mk('s6', UserRole.Student),
    ]);
    for (const u of created) ids[u.name] = u._id.toString();
    const [p1] = await users.create([
      mk('parent1', UserRole.Parent, { childrenIds: [ids.s1] }),
    ]);
    ids.parent1 = p1._id.toString();

    const cls = (
      name: string,
      teacher: string,
      students: string[],
      branch = B1,
    ) => ({
      name,
      teacherId: oid(teacher),
      studentIds: students.map(oid),
      branchId: branch,
      status: 'active',
    });
    const [c1, c2, c3, c5] = await classes.create([
      cls('Lớp 1', 'teacherA', ['s1', 's2', 's3', 's4']),
      cls('Lớp 2', 'teacherB', ['s1']),
      cls('Lớp 3', 'teacherC', ['s5'], B2),
      cls('Lớp 5', 'teacherA', ['s3']),
    ]);
    ids.class1 = c1._id.toString();
    ids.class2 = c2._id.toString();
    ids.class3 = c3._id.toString();
    ids.class5 = c5._id.toString();
    // Lớp có studentIds dạng chuỗi (dữ liệu cũ), ghi thẳng để mongoose không ép kiểu.
    const legacy = await classes.collection.insertOne({
      name: 'Lớp 4',
      teacherId: oid('teacherA'),
      studentIds: [ids.s6],
      branchId: B1,
      status: 'active',
    });
    ids.class4 = legacy.insertedId.toString();

    const now = Date.now();
    const period = (name: string, extra: Record<string, unknown> = {}) => ({
      name,
      startDate: new Date(now - DAY),
      endDate: new Date(now + DAY),
      status: 'active',
      createdBy: oid('admin'),
      ...extra,
    });
    const ps = await periods.create([
      period('open'),
      period('b2', { branchId: B2 }),
      period('closed', { status: 'closed' }),
      period('future', {
        startDate: new Date(now + DAY),
        endDate: new Date(now + 2 * DAY),
      }),
      period('class2Only', { classIds: [oid('class2')] }),
      period('teacherBOnly', { teacherIds: [oid('teacherB')] }),
      period('draft', { status: 'draft' }),
    ]);
    [
      'pOpen',
      'pB2',
      'pClosed',
      'pFuture',
      'pClass2',
      'pTeacherB',
      'pDraft',
    ].forEach((k, i) => (ids[k] = ps[i]._id.toString()));

    for (const key of [
      'admin',
      'teacherA',
      'teacherB',
      's1',
      's2',
      's3',
      's4',
      's5',
      's6',
      'parent1',
    ]) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@fb-test.com`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('POST /feedback (G5b-6, G5b-V1, G5b-9)', () => {
    it('HS đánh giá GV lớp mình trong đợt mở: 201; lần 2 => 400 ALREADY_SUBMITTED', async () => {
      const res = await submit('s1', {
        teacherId: ids.teacherA,
        classId: ids.class1,
        evaluationPeriodId: ids.pOpen,
        comment: 'Zebra',
      }).expect(201);
      expect(res.body.studentId).toBe(ids.s1);
      const again = await submit('s1', {
        teacherId: ids.teacherA,
        classId: ids.class1,
        evaluationPeriodId: ids.pOpen,
      }).expect(400);
      expect(again.body.code).toBe('FEEDBACK_ALREADY_SUBMITTED');
    });

    it('Không gửi lớp: tự chọn khi chỉ có 1 lớp hợp lệ; nhiều lớp => 400 CLASS_REQUIRED', async () => {
      const res = await submit('s2', {
        teacherId: ids.teacherA,
        evaluationPeriodId: ids.pOpen,
        comment: 'An',
      }).expect(201);
      expect(res.body.classId).toBe(ids.class1);
      const amb = await submit('s3', {
        teacherId: ids.teacherA,
        evaluationPeriodId: ids.pOpen,
      }).expect(400);
      expect(amb.body.code).toBe('FEEDBACK_CLASS_REQUIRED');
    });

    it('Thiếu đợt => 400 PERIOD_REQUIRED; đợt đóng/chưa mở/nháp => 400 PERIOD_NOT_OPEN; đợt không tồn tại => 404', async () => {
      const r1 = await submit('s4', {
        teacherId: ids.teacherA,
        classId: ids.class1,
      }).expect(400);
      expect(r1.body.code).toBe('FEEDBACK_PERIOD_REQUIRED');
      for (const p of ['pClosed', 'pFuture', 'pDraft']) {
        const r = await submit('s4', {
          teacherId: ids.teacherA,
          classId: ids.class1,
          evaluationPeriodId: ids[p],
        }).expect(400);
        expect(r.body.code).toBe('FEEDBACK_PERIOD_NOT_OPEN');
      }
      await submit('s4', {
        teacherId: ids.teacherA,
        classId: ids.class1,
        evaluationPeriodId: new Types.ObjectId().toString(),
      }).expect(404);
    });

    it('GV không dạy HS, hoặc lớp của GV khác (G5b-V1) => 404', async () => {
      await submit('s1', {
        teacherId: ids.teacherC,
        evaluationPeriodId: ids.pOpen,
      }).expect(404);
      await submit('s1', {
        teacherId: ids.teacherA,
        classId: ids.class2,
        evaluationPeriodId: ids.pOpen,
      }).expect(404);
      await submit('s4', {
        teacherId: ids.teacherA,
        classId: ids.class3,
        evaluationPeriodId: ids.pOpen,
      }).expect(404);
    });

    it('Lớp không thuộc đợt (khác cơ sở, ngoài danh sách lớp/GV) => 400 CLASS_NOT_IN_PERIOD', async () => {
      for (const p of ['pB2', 'pClass2', 'pTeacherB']) {
        const r = await submit('s4', {
          teacherId: ids.teacherA,
          classId: ids.class1,
          evaluationPeriodId: ids[p],
        }).expect(400);
        expect(r.body.code).toBe('FEEDBACK_CLASS_NOT_IN_PERIOD');
      }
      await submit('s1', {
        teacherId: ids.teacherB,
        evaluationPeriodId: ids.pClass2,
      }).expect(201);
      await submit('s5', {
        teacherId: ids.teacherC,
        evaluationPeriodId: ids.pB2,
      }).expect(201);
    });

    it('G5b-9: lớp lưu studentIds dạng chuỗi vẫn đánh giá được', async () => {
      await submit('s6', {
        teacherId: ids.teacherA,
        classId: ids.class4,
        evaluationPeriodId: ids.pOpen,
      }).expect(201);
    });

    it('Gửi đồng thời 2 lần: chỉ 1 lần thành công', async () => {
      const body = {
        teacherId: ids.teacherA,
        classId: ids.class5,
        evaluationPeriodId: ids.pOpen,
      };
      const results = await Promise.all([
        submit('s3', body),
        submit('s3', body),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    });

    it('Dữ liệu sai => 400; GV, PH => 403', async () => {
      await submit('s4', {
        teacherId: 'abc',
        evaluationPeriodId: ids.pOpen,
      }).expect(400);
      await submit('s4', {
        teacherId: ids.teacherA,
        classId: 'abc',
        evaluationPeriodId: ids.pOpen,
      }).expect(400);
      await submit('s4', {
        teacherId: ids.teacherA,
        evaluationPeriodId: ids.pOpen,
        comment: 'x'.repeat(1001),
      }).expect(400);
      await submit('teacherA', {
        teacherId: ids.teacherB,
        evaluationPeriodId: ids.pOpen,
      }).expect(403);
      await submit('parent1', {
        teacherId: ids.teacherA,
        evaluationPeriodId: ids.pOpen,
      }).expect(403);
    });
  });

  describe('GET /feedback/pending', () => {
    it('Chỉ đợt áp dụng cho lớp mình, bỏ lượt đã nộp, không có email GV', async () => {
      const res = await http()
        .get('/feedback/pending')
        .set(as('s1'))
        .expect(200);
      const names = res.body.activePeriods
        .map((p: { name: string }) => p.name)
        .sort();
      expect(names).toEqual(['class2Only', 'open', 'teacherBOnly']);
      const pending = res.body.pendingEvaluations as {
        className: string;
        periodName: string;
        teacher: { _id: string; email?: string };
      }[];
      // Đã nộp: (GV A, lớp 1, open) và (GV B, lớp 2, class2Only).
      expect(
        pending.map((p) => `${p.periodName}:${p.className}`).sort(),
      ).toEqual(['open:Lớp 2', 'teacherBOnly:Lớp 2']);
      pending.forEach((p) => expect(p.teacher.email).toBeUndefined());
    });
  });

  describe('GET /feedback/my-ratings (G5b-8, G5b-V2, quyết định c)', () => {
    type Ratings = {
      stats: { averageRating: number | null; averageCriteria: unknown };
      statsHidden: boolean;
      totalFeedbacks: number;
      goodRatings: number | null;
      classes: {
        className: string;
        periodName: string;
        totalFeedbacks: number;
        averageRating: number | null;
        averageCriteria: unknown;
        statsHidden: boolean;
        comments: string[];
        commentsHidden: boolean;
      }[];
      feedbacks: Record<string, unknown>[];
    };
    const myRatings = async (who: string) =>
      (await http().get('/feedback/my-ratings').set(as(who)).expect(200))
        .body as Ratings;
    const group = (r: Ratings, cls: string) =>
      r.classes.find((c) => c.className === cls);

    it('Nhóm dưới 3 lượt: chỉ có số lượt, ẩn điểm trung bình và nhận xét', async () => {
      const r = await myRatings('teacherA');
      const g1 = group(r, 'Lớp 1');
      expect(g1?.totalFeedbacks).toBe(2);
      expect(g1?.averageRating).toBeNull();
      expect(g1?.averageCriteria).toBeNull();
      expect(g1?.statsHidden).toBe(true);
      // Tổng của GV A đã đủ 4 lượt (lớp 1, 4, 5) nên số tổng vẫn hiện.
      expect(r.totalFeedbacks).toBe(4);
      expect(r.statsHidden).toBe(false);
      expect(r.stats.averageRating).toBe(4);
      expect(r.goodRatings).toBe(4);
      expect(g1?.commentsHidden).toBe(true);
      expect(g1?.comments).toEqual([]);
      expect(r.feedbacks).toEqual([]);
    });

    it('Đủ 3 lượt: hiện nhận xét theo thứ tự chữ cái, không có _id/createdAt/rating', async () => {
      await submit('s4', {
        teacherId: ids.teacherA,
        classId: ids.class1,
        evaluationPeriodId: ids.pOpen,
        comment: 'Bình',
        rating: 5,
      }).expect(201);
      const r = await myRatings('teacherA');
      const g1 = group(r, 'Lớp 1');
      expect(g1?.totalFeedbacks).toBe(3);
      expect(g1?.averageRating).toBe(4.3);
      expect(g1?.statsHidden).toBe(false);
      expect(g1?.commentsHidden).toBe(false);
      expect(g1?.comments).toEqual(['An', 'Bình', 'Zebra']);
      expect(r.feedbacks).toHaveLength(3);
      for (const f of r.feedbacks) {
        expect(Object.keys(f).sort()).toEqual([
          'className',
          'comment',
          'periodName',
        ]);
      }
      expect(JSON.stringify(r)).not.toMatch(/studentId|createdAt|"_id"/);
    });

    it('Chỉ thấy đánh giá của mình; tổng dưới 3 lượt thì ẩn số; HS => 403', async () => {
      const r = await myRatings('teacherB');
      expect(r.totalFeedbacks).toBe(1);
      // Tổng dưới 3 lượt: ẩn cả điểm trung bình, tiêu chí và số lượt tốt.
      expect(r.statsHidden).toBe(true);
      expect(r.stats).toEqual({ averageRating: null, averageCriteria: null });
      expect(r.goodRatings).toBeNull();
      expect(r.classes[0].averageRating).toBeNull();
      await http().get('/feedback/my-ratings').set(as('s1')).expect(403);
    });
  });

  describe('GET /feedback/periods (G5b-7)', () => {
    it('HS chỉ thấy đợt áp dụng cho lớp mình (không gồm nháp), không có lớp/GV/người tạo', async () => {
      const res = await http()
        .get('/feedback/periods')
        .set(as('s1'))
        .expect(200);
      const names = res.body.map((p: { name: string }) => p.name).sort();
      expect(names).toEqual([
        'class2Only',
        'closed',
        'future',
        'open',
        'teacherBOnly',
      ]);
      for (const p of res.body) {
        expect(p.classIds).toBeUndefined();
        expect(p.teacherIds).toBeUndefined();
        expect(p.createdBy).toBeUndefined();
      }
      const s5 = await http()
        .get('/feedback/periods')
        .set(as('s5'))
        .expect(200);
      expect(s5.body.map((p: { name: string }) => p.name).sort()).toEqual([
        'b2',
        'closed',
        'future',
        'open',
      ]);
    });

    it('periods/active: HS chỉ thấy đợt đang mở của mình; admin thấy mọi đợt đang mở', async () => {
      const res = await http()
        .get('/feedback/periods/active')
        .set(as('s1'))
        .expect(200);
      expect(res.body.map((p: { name: string }) => p.name).sort()).toEqual([
        'class2Only',
        'open',
        'teacherBOnly',
      ]);
      const admin = await http()
        .get('/feedback/periods/active')
        .set(as('admin'))
        .expect(200);
      expect(admin.body).toHaveLength(4);
    });

    it('Admin xem mọi đợt; branchId sai => 400; GV, PH => 403', async () => {
      const res = await http()
        .get('/feedback/periods')
        .set(as('admin'))
        .expect(200);
      expect(res.body).toHaveLength(7);
      const bad = await http()
        .get('/feedback/periods?branchId=abc')
        .set(as('admin'))
        .expect(400);
      expect(bad.body.code).toBe('FEEDBACK_INVALID_FILTER');
      await http().get('/feedback/periods').set(as('teacherA')).expect(403);
      await http().get('/feedback/periods').set(as('parent1')).expect(403);
    });
  });

  describe('Admin: đợt đánh giá và thống kê', () => {
    const base = {
      name: 'Đợt mới',
      startDate: new Date(Date.now()).toISOString(),
      endDate: new Date(Date.now() + DAY).toISOString(),
    };

    it('Tạo đợt: branchId rỗng = mọi cơ sở (web); sai id => 400; kết thúc trước bắt đầu => 400', async () => {
      const ok = await http()
        .post('/feedback/periods')
        .set(as('admin'))
        .send({ ...base, branchId: '' })
        .expect(201);
      expect(ok.body.branchId).toBeUndefined();
      await http()
        .post('/feedback/periods')
        .set(as('admin'))
        .send({ ...base, branchId: 'abc' })
        .expect(400);
      await http()
        .post('/feedback/periods')
        .set(as('admin'))
        .send({ ...base, classIds: ['abc'] })
        .expect(400);
      const range = await http()
        .post('/feedback/periods')
        .set(as('admin'))
        .send({ ...base, endDate: new Date(Date.now() - DAY).toISOString() })
        .expect(400);
      expect(range.body.code).toBe('FEEDBACK_PERIOD_INVALID_RANGE');
      await http()
        .delete(`/feedback/periods/${ok.body._id}`)
        .set(as('admin'))
        .expect(200);
    });

    it('Sửa đợt: kiểm khoảng ngày với giá trị đang lưu; id sai => 404', async () => {
      const r = await http()
        .patch(`/feedback/periods/${ids.pFuture}`)
        .set(as('admin'))
        .send({ endDate: new Date(Date.now()).toISOString() })
        .expect(400);
      expect(r.body.code).toBe('FEEDBACK_PERIOD_INVALID_RANGE');
      await http()
        .patch('/feedback/periods/abc')
        .set(as('admin'))
        .send({ name: 'x' })
        .expect(404);
      await http().get('/feedback/periods/abc').set(as('admin')).expect(404);
      await http().delete('/feedback/periods/abc').set(as('admin')).expect(404);
    });

    it('GET /feedback: tham số lọc sai => 400', async () => {
      for (const q of [
        'teacherId=abc',
        'periodId=abc',
        'classId=abc',
        'branchId=abc',
      ]) {
        const r = await http()
          .get(`/feedback?${q}`)
          .set(as('admin'))
          .expect(400);
        expect(r.body.code).toBe('FEEDBACK_INVALID_FILTER');
      }
    });

    it('statistics/by-class chỉ tính đánh giá dành cho GV đang dạy lớp (G5b-V1)', async () => {
      // Bản ghi lạc (dữ liệu cũ): đánh giá GV B nhưng gắn vào lớp 1 của GV A.
      await feedbacks.collection.insertOne({
        teacherId: oid('teacherB'),
        studentId: oid('s2'),
        classId: oid('class1'),
        evaluationPeriodId: oid('pOpen'),
        rating: 1,
        status: 'submitted',
        anonymous: true,
      });
      const res = await http()
        .get(`/feedback/statistics/by-class?periodId=${ids.pOpen}`)
        .set(as('admin'))
        .expect(200);
      const c1 = res.body.find(
        (c: { className: string }) => c.className === 'Lớp 1',
      );
      expect(c1.totalEvaluated).toBe(3);
      await http()
        .get('/feedback/statistics/by-class')
        .set(as('teacherA'))
        .expect(403);
    });
  });
});
