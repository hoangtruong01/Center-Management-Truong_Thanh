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
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { vnDateKey } from '../src/utils/vn-time';

/**
 * GET /assignments/my: bài tập của học sinh kèm trạng thái, bài nộp, điểm, nhận xét.
 * Lớp 1: HS 1 (6 bài, đủ các trạng thái). Lớp 2: HS 2 (1 bài).
 * Lớp 3: HS 1 đã rời lớp nhưng còn bài đã nộp.
 */
describe('GET /assignments/my (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const DAY = 86_400_000;

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const my = (who: string, studentId?: string) =>
    http()
      .get('/assignments/my')
      .query(studentId ? { studentId } : {})
      .set(as(who));

  type Item = {
    assignment: { _id: string; title: string; className: string; teacherName?: string };
    state: string;
    submission: { fileUrls: string[]; content?: string } | null;
    grade: { score: number; maxScore: number; feedback?: string } | null;
  };
  const byTitle = (items: Item[]) => new Map(items.map((i) => [i.assignment.title, i]));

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
    const grades = app.get<Model<GradeDocument>>(getModelToken(Grade.name));

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const mk = (key: string, role: UserRole, extra: Record<string, unknown> = {}) => ({
      name: key,
      email: `${key}@my.test`,
      passwordHash,
      role,
      status: UserStatus.Active,
      ...extra,
    });
    const [admin, teacher, student1, student2] = await users.create([
      mk('admin', UserRole.Admin),
      mk('teacher', UserRole.Teacher, { name: 'Cô Lan' }),
      mk('student1', UserRole.Student),
      mk('student2', UserRole.Student),
    ]);
    void admin;
    ids.student1 = student1._id.toString();
    ids.student2 = student2._id.toString();
    await users.create([
      mk('parent1', UserRole.Parent, { childrenIds: [ids.student1] }),
      mk('parentMulti', UserRole.Parent, { childrenIds: [ids.student1, ids.student2] }),
      mk('parentEmail', UserRole.Parent, { childEmail: 'student2@my.test' }),
      mk('parentNone', UserRole.Parent),
    ]);

    const [c1, c2, c3] = await classes.create([
      { name: 'Toán 9A', teacherId: teacher._id, studentIds: [student1._id] },
      { name: 'Văn 9B', teacherId: teacher._id, studentIds: [student2._id] },
      { name: 'Lớp cũ', teacherId: teacher._id, studentIds: [] },
    ]);

    const now = Date.now();
    const mkA = (title: string, classId: unknown, dueDate: Date) => ({
      title,
      classId,
      dueDate,
      type: AssignmentType.Assignment,
      maxScore: 10,
      createdBy: teacher._id,
    });
    const [aOpen, aToday, aOverdue, aSubmitted, aLate, aGraded, aOther, aOld] =
      await assignments.create([
        mkA('open', c1._id, new Date(now + 3 * DAY)),
        mkA('today', c1._id, new Date(now + 60_000)),
        mkA('overdue', c1._id, new Date(now - DAY)),
        mkA('submitted', c1._id, new Date(now + 2 * DAY)),
        mkA('late', c1._id, new Date(now - 2 * DAY)),
        mkA('graded', c1._id, new Date(now - 3 * DAY)),
        mkA('other-class', c2._id, new Date(now + DAY)),
        mkA('old-class', c3._id, new Date(now - 30 * DAY)),
      ]);
    void aOpen;
    void aToday;
    void aOverdue;
    ids.todayDue = new Date(now + 60_000).toISOString();

    const sub = (assignmentId: unknown, status: SubmissionStatus, extra = {}) => ({
      assignmentId,
      studentId: student1._id,
      submittedAt: new Date(),
      status,
      ...extra,
    });
    await submissions.create([
      sub(aSubmitted._id, SubmissionStatus.Submitted, {
        content: 'Bài làm',
        fileUrls: ['https://files.example.com/a.pdf'],
        fileUrl: 'https://files.example.com/a.pdf',
      }),
      sub(aLate._id, SubmissionStatus.Late, { fileUrl: 'https://files.example.com/cu.pdf' }),
      sub(aGraded._id, SubmissionStatus.Submitted, { content: 'x', graded: true, grade: 8.5, maxScore: 10 }),
      sub(aOld._id, SubmissionStatus.Submitted, { content: 'bài cũ' }),
    ]);
    await grades.create({
      studentId: student1._id,
      classId: c1._id,
      assignmentId: aGraded._id,
      score: 8.5,
      maxScore: 10,
      gradedBy: teacher._id,
      gradedAt: new Date(),
      feedback: 'Em làm tốt, chú ý trình bày',
    });
    void aOther;

    for (const key of [
      'admin', 'teacher', 'student1', 'student2', 'parent1', 'parentMulti', 'parentEmail', 'parentNone',
    ]) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@my.test`, password: 'Test123!' })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('học sinh thấy bài của lớp mình + bài đã nộp ở lớp cũ, đủ trạng thái', async () => {
    const res = await my('student1').expect(200);
    expect(res.body.studentId).toBe(ids.student1);
    expect(res.body.classes).toEqual([{ _id: expect.any(String), name: 'Toán 9A' }]);
    const items = byTitle(res.body.items as Item[]);
    expect([...items.keys()].sort()).toEqual(
      ['graded', 'late', 'old-class', 'open', 'overdue', 'submitted', 'today'].sort(),
    );
    expect(items.get('open')!.state).toBe('open');
    // Gần nửa đêm, hạn có thể rơi sang ngày hôm sau theo giờ VN
    const sameVnDay = vnDateKey(new Date(ids.todayDue)) === vnDateKey(new Date());
    expect(items.get('today')!.state).toBe(sameVnDay ? 'due_today' : 'open');
    expect(items.get('overdue')!.state).toBe('overdue');
    expect(items.get('submitted')!.state).toBe('submitted');
    expect(items.get('late')!.state).toBe('late');
    expect(items.get('graded')!.state).toBe('graded');
    expect(items.get('old-class')!.assignment.className).toBe('Lớp cũ');
    expect(items.get('open')!.assignment.teacherName).toBe('Cô Lan');

    expect(res.body.counts).toEqual({
      total: 7,
      open: sameVnDay ? 1 : 2,
      due_today: sameVnDay ? 1 : 0,
      overdue: 1,
      submitted: 2, // 'submitted' + 'old-class'
      late: 1,
      graded: 1,
    });
  });

  it('bài nộp và điểm: fileUrls luôn là mảng, nhận xét của giáo viên hiện cho học sinh', async () => {
    const items = byTitle((await my('student1').expect(200)).body.items as Item[]);
    expect(items.get('open')!.submission).toBeNull();
    expect(items.get('open')!.grade).toBeNull();
    expect(items.get('submitted')!.submission).toMatchObject({
      content: 'Bài làm',
      fileUrls: ['https://files.example.com/a.pdf'],
    });
    expect(items.get('late')!.submission!.fileUrls).toEqual(['https://files.example.com/cu.pdf']);
    expect(items.get('graded')!.grade).toMatchObject({
      score: 8.5,
      maxScore: 10,
      feedback: 'Em làm tốt, chú ý trình bày',
    });
  });

  it('học sinh xem của bạn khác => 404, của mình qua studentId => 200', async () => {
    await my('student1', ids.student2).expect(404);
    await my('student1', ids.student1).expect(200);
  });

  it('phụ huynh 1 con: không cần studentId; con người khác => 404', async () => {
    const res = await my('parent1').expect(200);
    expect(res.body.studentId).toBe(ids.student1);
    expect(res.body.items).toHaveLength(7);
    await my('parent1', ids.student2).expect(404);
  });

  it('phụ huynh nhiều con phải chọn con', async () => {
    const res = await my('parentMulti').expect(400);
    expect(res.body.message).toBe('Phụ huynh có nhiều con: cần chọn con (studentId)');
    const child2 = await my('parentMulti', ids.student2).expect(200);
    expect((child2.body.items as Item[]).map((i) => i.assignment.title)).toEqual(['other-class']);
  });

  it('phụ huynh liên kết qua email con', async () => {
    const res = await my('parentEmail').expect(200);
    expect(res.body.studentId).toBe(ids.student2);
  });

  it('phụ huynh chưa liên kết con => 404', async () => {
    const res = await my('parentNone').expect(404);
    expect(res.body.message).toBe('Tài khoản chưa được liên kết với học sinh nào');
  });

  it('admin phải truyền studentId', async () => {
    await my('admin').expect(400);
    const res = await my('admin', ids.student2).expect(200);
    expect(res.body.items).toHaveLength(1);
  });

  it('giáo viên => 403; studentId sai định dạng => 400; chưa đăng nhập => 401', async () => {
    await my('teacher').expect(403);
    await my('student1', 'abc').expect(400);
    await http().get('/assignments/my').expect(401);
  });
});
