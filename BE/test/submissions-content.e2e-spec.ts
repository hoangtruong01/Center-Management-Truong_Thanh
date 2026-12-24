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

/** Bài nộp có nội dung chữ và nhiều file; fileUrl cũ vẫn dùng được. */
describe('Submissions: nội dung chữ và nhiều file (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let submissions: Model<SubmissionDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const assignmentIds: string[] = [];
  let next = 0;
  const nextAssignment = () => assignmentIds[next++];

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const FILE = (n: number) => `https://files.example.com/bai-${n}.pdf`;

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

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const [teacher, student] = await users.create([
      { name: 'GV', email: 'gv@sc.test', passwordHash, role: UserRole.Teacher, status: UserStatus.Active },
      { name: 'HS', email: 'hs@sc.test', passwordHash, role: UserRole.Student, status: UserStatus.Active },
    ]);
    ids.student = student._id.toString();
    const cls = await classes.create({
      name: 'Lớp nộp bài',
      teacherId: teacher._id,
      studentIds: [student._id],
    });
    const due = new Date(Date.now() + 7 * 86_400_000);
    const created = await assignments.create(
      Array.from({ length: 12 }, (_, i) => ({
        title: `Bài ${i + 1}`,
        classId: cls._id,
        type: AssignmentType.Assignment,
        dueDate: due,
        maxScore: 10,
        createdBy: teacher._id,
      })),
    );
    created.forEach((a) => assignmentIds.push(a._id.toString()));

    for (const [key, email] of [['teacher', 'gv@sc.test'], ['student', 'hs@sc.test']]) {
      const res = await http().post('/auth/login').send({ email, password: 'Test123!' }).expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  const submit = (body: Record<string, unknown>) =>
    http().post('/submissions').set(as('student')).send(body);

  it('chỉ nội dung chữ', async () => {
    const res = await submit({ assignmentId: nextAssignment(), content: '  Bài làm: 2 + 2 = 4  ' }).expect(201);
    expect(res.body.content).toBe('Bài làm: 2 + 2 = 4');
    expect(res.body.fileUrls).toEqual([]);
    expect(res.body.files).toEqual([]);
    expect(res.body.fileUrl).toBeUndefined();
  });

  it('nhiều file + chữ; fileUrl = file đầu để client cũ vẫn mở được', async () => {
    const res = await submit({
      assignmentId: nextAssignment(),
      content: 'Xem file đính kèm',
      fileUrls: [FILE(1), FILE(2), FILE(3)],
    }).expect(201);
    expect(res.body.fileUrls).toEqual([FILE(1), FILE(2), FILE(3)]);
    expect(res.body.fileUrl).toBe(FILE(1));
    // Link ngoài: tên theo phần cuối URL, loại đoán theo đuôi, không có dung lượng
    expect(res.body.files).toEqual(
      [1, 2, 3].map((n) => ({
        fileUrl: FILE(n),
        fileName: `bai-${n}.pdf`,
        mimeType: 'application/pdf',
        size: null,
      })),
    );
  });

  it('client cũ gửi fileUrl vẫn nộp được, response có fileUrls', async () => {
    const res = await submit({ assignmentId: nextAssignment(), fileUrl: FILE(9) }).expect(201);
    expect(res.body.fileUrl).toBe(FILE(9));
    expect(res.body.fileUrls).toEqual([FILE(9)]);
  });

  it('fileUrl và fileUrls trùng nhau thì không lặp', async () => {
    const res = await submit({
      assignmentId: nextAssignment(),
      fileUrl: FILE(1),
      fileUrls: [FILE(1), FILE(2)],
    }).expect(201);
    expect(res.body.fileUrls).toEqual([FILE(1), FILE(2)]);
  });

  it('không có chữ lẫn file => 400 tiếng Việt', async () => {
    const res = await submit({ assignmentId: nextAssignment() }).expect(400);
    expect(res.body.message).toBe('Bài nộp cần có nội dung bài làm hoặc ít nhất một file');
    const ws = await submit({ assignmentId: assignmentIds[next - 1], content: '   ', fileUrls: [] }).expect(400);
    expect(ws.body.message).toBe('Bài nộp cần có nội dung bài làm hoặc ít nhất một file');
  });

  it('quá 5 file, đường dẫn sai, chữ quá dài => 400', async () => {
    const a = nextAssignment();
    await submit({ assignmentId: a, fileUrls: [1, 2, 3, 4, 5, 6].map(FILE) }).expect(400);
    // 5 file + fileUrl khác => 6 file sau khi gộp
    await submit({ assignmentId: a, fileUrls: [1, 2, 3, 4, 5].map(FILE), fileUrl: FILE(6) }).expect(400);
    await submit({ assignmentId: a, fileUrls: ['javascript:alert(1)'] }).expect(400);
    await submit({ assignmentId: a, fileUrls: ['ftp://x.example.com/a'] }).expect(400);
    await submit({ assignmentId: a, content: 'x'.repeat(5001) }).expect(400);
    // không bài nào được tạo cho bài tập này
    expect(await submissions.countDocuments({ assignmentId: a })).toBe(0);
  });

  it('bài nộp cũ chỉ có fileUrl: GET trả fileUrls = [fileUrl]', async () => {
    const legacy = await submissions.create({
      assignmentId: nextAssignment(),
      studentId: ids.student,
      fileUrl: FILE(7),
      submittedAt: new Date(),
      status: SubmissionStatus.Submitted,
    });
    const one = await http().get(`/submissions/${legacy._id}`).set(as('student')).expect(200);
    expect(one.body.fileUrls).toEqual([FILE(7)]);
    const list = await http().get(`/submissions/student/${ids.student}`).set(as('teacher')).expect(200);
    const item = (list.body as { _id: string; fileUrls: string[] }[]).find(
      (s) => s._id === legacy._id.toString(),
    );
    expect(item?.fileUrls).toEqual([FILE(7)]);
  });
});
