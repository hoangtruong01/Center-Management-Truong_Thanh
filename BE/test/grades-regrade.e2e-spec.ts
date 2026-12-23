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
import { Grade, GradeDocument } from '../src/grades/schemas/grade.schema';
import {
  Notification,
  NotificationDocument,
} from '../src/notifications/schemas/notification.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * POST /grades/assignment: chấm lần đầu, chấm lại (cập nhật, không báo "đã chấm"),
 * và chỉ admin hoặc giáo viên dạy lớp của bài mới chấm được.
 */
describe('Grades: chấm và chấm lại bài tập (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let grades: Model<GradeDocument>;
  let submissions: Model<SubmissionDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const grade = (who: string, body: Record<string, unknown>) =>
    http().post('/grades/assignment').set(as(who)).send(body);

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
    submissions = app.get<Model<SubmissionDocument>>(getModelToken(Submission.name));
    grades = app.get<Model<GradeDocument>>(getModelToken(Grade.name));

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const mk = (key: string, role: UserRole, extra: Record<string, unknown> = {}) => ({
      name: key,
      email: `${key}@regrade.test`,
      passwordHash,
      role,
      status: UserStatus.Active,
      ...extra,
    });
    const [, teacherA, teacherB, student] = await users.create([
      mk('admin', UserRole.Admin),
      mk('teacherA', UserRole.Teacher),
      mk('teacherB', UserRole.Teacher),
      mk('student', UserRole.Student),
    ]);
    await users.create([mk('parent', UserRole.Parent, { childrenIds: [student._id.toString()] })]);

    const [c1] = await classes.create([
      { name: 'Lớp A', teacherId: teacherA._id, studentIds: [student._id] },
      { name: 'Lớp B', teacherId: teacherB._id, studentIds: [] },
    ]);
    const base = {
      classId: c1._id,
      type: AssignmentType.Assignment,
      dueDate: new Date(Date.now() + 86_400_000),
      maxScore: 10,
      createdBy: teacherA._id,
    };
    const [a1, a2] = await assignments.create([
      { ...base, title: 'Bài 1' },
      { ...base, title: 'Bài 2' },
    ]);
    const mkSub = (assignmentId: unknown) => ({
      assignmentId,
      studentId: student._id,
      content: 'bài làm',
      submittedAt: new Date(),
      status: SubmissionStatus.Submitted,
    });
    const [s1, s2] = await submissions.create([mkSub(a1._id), mkSub(a2._id)]);
    ids.s1 = s1._id.toString();
    ids.s2 = s2._id.toString();

    for (const key of ['admin', 'teacherA', 'teacherB', 'student', 'parent']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@regrade.test`, password: 'Test123!' })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  const view = async (submissionId: string) =>
    (await http().get(`/submissions/${submissionId}`).set(as('student')).expect(200)).body as {
      score: number | null;
      feedback: string | null;
      graded: boolean;
      grade?: number;
    };

  it('giáo viên lớp khác không chấm được (404), không tạo điểm', async () => {
    const res = await grade('teacherB', { submissionId: ids.s1, score: 5 }).expect(404);
    expect(res.body.message).toBe('Không tìm thấy dữ liệu');
    expect(await grades.countDocuments()).toBe(0);
  });

  it('học sinh, phụ huynh => 403', async () => {
    await grade('student', { submissionId: ids.s1, score: 10 }).expect(403);
    await grade('parent', { submissionId: ids.s1, score: 10 }).expect(403);
  });

  it('chấm lần đầu', async () => {
    const res = await grade('teacherA', {
      submissionId: ids.s1,
      score: 8.5,
      feedback: '  Làm tốt  ',
    }).expect(201);
    expect(res.body).toMatchObject({ score: 8.5, maxScore: 10, feedback: 'Làm tốt', regraded: false, previousScore: null });
    expect(await view(ids.s1)).toMatchObject({ score: 8.5, feedback: 'Làm tốt', graded: true, grade: 8.5 });
  });

  it('chấm lại: cập nhật điểm và nhận xét, chỉ 1 bản ghi điểm', async () => {
    const res = await grade('teacherA', {
      submissionId: ids.s1,
      score: 9,
      feedback: 'Đã sửa lỗi trình bày',
    }).expect(201);
    expect(res.body).toMatchObject({ score: 9, regraded: true, previousScore: 8.5 });
    expect(await grades.countDocuments({ assignmentId: res.body.assignmentId._id })).toBe(1);
    expect(await view(ids.s1)).toMatchObject({ score: 9, feedback: 'Đã sửa lỗi trình bày', grade: 9 });
  });

  it('chấm lại không gửi feedback thì giữ nhận xét cũ; gửi rỗng thì xoá', async () => {
    await grade('teacherA', { submissionId: ids.s1, score: 7 }).expect(201);
    expect(await view(ids.s1)).toMatchObject({ score: 7, feedback: 'Đã sửa lỗi trình bày' });
    await grade('teacherA', { submissionId: ids.s1, score: 7, feedback: '' }).expect(201);
    expect(await view(ids.s1)).toMatchObject({ score: 7, feedback: null });
  });

  it('admin chấm lại được', async () => {
    const res = await grade('admin', { submissionId: ids.s1, score: 10 }).expect(201);
    expect(res.body.regraded).toBe(true);
  });

  it('điểm vượt tối đa => 400 kèm code SCORE_EXCEEDS_MAX', async () => {
    const res = await grade('teacherA', { submissionId: ids.s2, score: 11 }).expect(400);
    expect(res.body).toMatchObject({
      code: 'SCORE_EXCEEDS_MAX',
      message: 'Điểm không được lớn hơn điểm tối đa của bài (10)',
      maxScore: 10,
    });
    expect((await submissions.findById(ids.s2).lean())?.graded).toBe(false);
  });

  it('dữ liệu sai => 400; bài nộp không tồn tại => 404', async () => {
    await grade('teacherA', { submissionId: ids.s2, score: -1 }).expect(400);
    await grade('teacherA', { submissionId: 'abc', score: 5 }).expect(400);
    await grade('teacherA', { submissionId: ids.s2, score: 5, feedback: 'x'.repeat(2001) }).expect(400);
    await grade('teacherA', { submissionId: '6650f0f0f0f0f0f0f0f0f0f0', score: 5 }).expect(404);
  });

  it('thông báo "đã được chấm": lần đầu + mỗi lần chấm lại, không ghi điểm; chấm lỗi không báo', async () => {
    const notifs = app.get<Model<NotificationDocument>>(getModelToken(Notification.name));
    const all = await notifs.find({ type: 'grade' }).sort({ createdAt: 1 }).lean();
    const studentId = (await submissions.findById(ids.s1).lean())?.studentId?.toString();
    // Của riêng học sinh (phụ huynh liên kết cũng nhận bản riêng)
    const list = all.filter((n) => n.userId?.toString() === studentId);
    expect(list.length).toBeGreaterThanOrEqual(2);
    expect(list[0].dedupeKey).toBe(`grade:${ids.s1}`);
    expect(list.slice(1).every((n) => n.dedupeKey?.startsWith(`grade:${ids.s1}:`))).toBe(true);
    for (const n of all) {
      expect(n).toMatchObject({ title: 'Bài đã được chấm', body: 'Bài 1 đã được chấm' });
      expect(n.link).toMatch(/^\/assignments\/[0-9a-f]{24}$/);
    }
    // Bài 2 chỉ bị chấm lỗi (vượt tối đa, dữ liệu sai): không có thông báo
    expect(all.some((n) => n.dedupeKey?.startsWith(`grade:${ids.s2}`))).toBe(false);
  });
});
