import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { ClassEntity, ClassDocument } from '../src/classes/schemas/class.schema';
import {
  Assignment,
  AssignmentDocument,
  AssignmentType,
} from '../src/assignments/schemas/assignment.schema';
import {
  Submission,
  SubmissionDocument,
  SubmissionStatus,
} from '../src/submissions/schemas/submission.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/** Bài nộp trả kèm score, maxScore, feedback, gradedAt cho HS, PH, GV. */
describe('Submissions: điểm và nhận xét trong bài nộp (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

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

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));
    const assignments = app.get<Model<AssignmentDocument>>(getModelToken(Assignment.name));
    const submissions = app.get<Model<SubmissionDocument>>(getModelToken(Submission.name));

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const mk = (key: string, role: UserRole, extra: Record<string, unknown> = {}) => ({
      name: key,
      email: `${key}@fb.test`,
      passwordHash,
      role,
      status: UserStatus.Active,
      ...extra,
    });
    const [teacher, student] = await users.create([
      mk('teacher', UserRole.Teacher),
      mk('student', UserRole.Student),
    ]);
    await users.create([mk('parent', UserRole.Parent, { childrenIds: [student._id.toString()] })]);
    ids.student = student._id.toString();

    const cls = await classes.create({ name: 'Lớp', teacherId: teacher._id, studentIds: [student._id] });
    const base = {
      classId: cls._id,
      type: AssignmentType.Assignment,
      dueDate: new Date(Date.now() + 86_400_000),
      maxScore: 10,
      createdBy: teacher._id,
    };
    const [graded, ungraded, legacy] = await assignments.create([
      { ...base, title: 'Đã chấm' },
      { ...base, title: 'Chưa chấm' },
      { ...base, title: 'Bài cũ', maxScore: 20 },
    ]);
    ids.graded = graded._id.toString();
    const sub = (assignmentId: unknown, extra = {}) => ({
      assignmentId,
      studentId: student._id,
      content: 'bài làm',
      submittedAt: new Date(),
      status: SubmissionStatus.Submitted,
      ...extra,
    });
    const [sGraded, sUngraded, sLegacy] = await submissions.create([
      sub(graded._id),
      sub(ungraded._id),
      sub(legacy._id, { graded: true, grade: 15, maxScore: 20 }),
    ]);
    ids.sGraded = sGraded._id.toString();
    ids.sUngraded = sUngraded._id.toString();
    ids.sLegacy = sLegacy._id.toString();

    for (const key of ['teacher', 'student', 'parent']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@fb.test`, password: 'Test123!' })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }

    await http()
      .post('/grades/assignment')
      .set(as('teacher'))
      .send({ submissionId: ids.sGraded, score: 9, feedback: 'Bài tốt, cần trình bày rõ hơn' })
      .expect(201);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('học sinh xem chi tiết bài đã chấm: có điểm và nhận xét', async () => {
    const res = await http().get(`/submissions/${ids.sGraded}`).set(as('student')).expect(200);
    expect(res.body).toMatchObject({
      score: 9,
      maxScore: 10,
      feedback: 'Bài tốt, cần trình bày rõ hơn',
      graded: true,
      grade: 9,
    });
    expect(new Date(res.body.gradedAt).getTime()).not.toBeNaN();
    expect(res.body.fileUrls).toEqual([]);
  });

  it('bài chưa chấm: score/feedback/gradedAt = null, maxScore theo bài tập', async () => {
    const res = await http().get(`/submissions/${ids.sUngraded}`).set(as('student')).expect(200);
    expect(res.body).toMatchObject({ score: null, feedback: null, gradedAt: null, maxScore: 10 });
  });

  it('bài cũ chỉ có điểm trên bài nộp vẫn hiện điểm', async () => {
    const res = await http().get(`/submissions/${ids.sLegacy}`).set(as('student')).expect(200);
    expect(res.body).toMatchObject({ score: 15, maxScore: 20, feedback: null, gradedAt: null });
  });

  it('phụ huynh xem danh sách bài của con: có nhận xét', async () => {
    const res = await http().get(`/submissions/student/${ids.student}`).set(as('parent')).expect(200);
    const byId = new Map((res.body as { _id: string }[]).map((s) => [s._id, s]));
    expect(byId.get(ids.sGraded)).toMatchObject({ score: 9, feedback: 'Bài tốt, cần trình bày rõ hơn' });
    expect(byId.get(ids.sUngraded)).toMatchObject({ score: null, feedback: null });
  });

  it('giáo viên xem bài nộp theo bài tập: thấy nhận xét đã cho', async () => {
    const res = await http().get(`/submissions/assignment/${ids.graded}`).set(as('teacher')).expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ score: 9, maxScore: 10, feedback: 'Bài tốt, cần trình bày rõ hơn' });
    expect(res.body[0].studentId).toMatchObject({ name: 'student' });
  });
});
