import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { ClassEntity, ClassDocument } from '../src/classes/schemas/class.schema';
import {
  Assignment,
  AssignmentDocument,
  AssignmentType,
} from '../src/assignments/schemas/assignment.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * Lỗi bài tập / bài nộp: câu chữ tiếng Việt, kèm mã cố định trong body
 * { statusCode, code, message } để app dựa vào mã chứ không dựa vào câu chữ.
 */
describe('Lỗi tiếng Việt kèm mã cố định: bài tập, bài nộp (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let storageDir: string;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const assignmentIds: string[] = [];
  let next = 0;
  const nextAssignment = () => assignmentIds[next++];

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const FILE = (n: number) => `https://files.example.com/bai-${n}.pdf`;

  beforeAll(async () => {
    storageDir = mkdtempSync(join(tmpdir(), 'err-codes-'));
    process.env.SUBMISSION_FILES_DIR = storageDir;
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

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const mk = (key: string, role: UserRole, extra: Record<string, unknown> = {}) => ({
      name: key,
      email: `${key}@errvi.test`,
      passwordHash,
      role,
      status: UserStatus.Active,
      ...extra,
    });
    const [admin, teacher, s1, s2] = await users.create([
      mk('admin', UserRole.Admin),
      mk('teacher', UserRole.Teacher),
      mk('student1', UserRole.Student),
      mk('student2', UserRole.Student),
    ]);
    ids.admin = admin._id.toString();
    await users.create([
      mk('parentMulti', UserRole.Parent, { childrenIds: [s1._id, s2._id] }),
      mk('parentNone', UserRole.Parent),
    ]);
    const cls = await classes.create({
      name: 'Lớp mã lỗi',
      teacherId: teacher._id,
      studentIds: [s1._id, s2._id],
    });
    ids.class = cls._id.toString();
    const due = new Date(Date.now() + 7 * 86_400_000);
    const created = await assignments.create(
      Array.from({ length: 6 }, (_, i) => ({
        title: `Bài ${i + 1}`,
        classId: cls._id,
        type: AssignmentType.Assignment,
        dueDate: due,
        maxScore: 10,
        createdBy: teacher._id,
      })),
    );
    created.forEach((a) => assignmentIds.push(a._id.toString()));

    for (const key of ['admin', 'teacher', 'student1', 'parentMulti', 'parentNone']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@errvi.test`, password: 'Test123!' })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
    if (storageDir) rmSync(storageDir, { recursive: true, force: true });
  });

  const submit = (body: Record<string, unknown>) =>
    http().post('/submissions').set(as('student1')).send(body);

  describe('POST /submissions', () => {
    it('nộp lần 2 => 400 ALREADY_SUBMITTED, câu tiếng Việt', async () => {
      const a = nextAssignment();
      await submit({ assignmentId: a, content: 'Bài làm' }).expect(201);
      const res = await submit({ assignmentId: a, content: 'Nộp lại' }).expect(400);
      expect(res.body).toEqual({
        statusCode: 400,
        code: 'ALREADY_SUBMITTED',
        message: 'Bạn đã nộp bài tập này rồi',
      });
    });

    it('tải file sau khi đã nộp => 400 ALREADY_SUBMITTED', async () => {
      const a = nextAssignment();
      await submit({ assignmentId: a, content: 'Bài làm' }).expect(201);
      const res = await http()
        .post('/submissions/upload')
        .set(as('student1'))
        .field('assignmentId', a)
        .attach('file', PDF, { filename: 'a.pdf', contentType: 'application/pdf' })
        .expect(400);
      expect(res.body.code).toBe('ALREADY_SUBMITTED');
      expect(res.body.message).toBe('Bạn đã nộp bài tập này, không tải thêm file được');
    });

    it('bài trống => SUBMISSION_EMPTY; quá 5 file => TOO_MANY_FILES', async () => {
      const a = nextAssignment();
      const empty = await submit({ assignmentId: a, content: '  ' }).expect(400);
      expect(empty.body.code).toBe('SUBMISSION_EMPTY');
      expect(empty.body.message).toBe('Bài nộp cần có nội dung bài làm hoặc ít nhất một file');

      const many = await submit({
        assignmentId: a,
        fileUrls: [1, 2, 3, 4, 5].map(FILE),
        fileUrl: FILE(6),
      }).expect(400);
      expect(many.body.code).toBe('TOO_MANY_FILES');
      expect(many.body.message).toBe('Tối đa 5 file cho một bài nộp');
    });

    it('file nội bộ không thuộc học sinh => INVALID_ATTACHMENT', async () => {
      const res = await submit({
        assignmentId: nextAssignment(),
        fileUrls: ['/submissions/files/0123456789abcdef01234567'],
      }).expect(400);
      expect(res.body.code).toBe('INVALID_ATTACHMENT');
    });
  });

  describe('GET /assignments/my', () => {
    it('phụ huynh nhiều con không chọn con => 400 CHILD_REQUIRED', async () => {
      const res = await http().get('/assignments/my').set(as('parentMulti')).expect(400);
      expect(res.body.code).toBe('CHILD_REQUIRED');
    });

    it('phụ huynh chưa liên kết con => 404 NO_LINKED_CHILD', async () => {
      const res = await http().get('/assignments/my').set(as('parentNone')).expect(404);
      expect(res.body.code).toBe('NO_LINKED_CHILD');
      expect(res.body.message).toBe('Tài khoản chưa được liên kết với học sinh nào');
    });

    it('admin không truyền studentId => 400 STUDENT_REQUIRED', async () => {
      const res = await http().get('/assignments/my').set(as('admin')).expect(400);
      expect(res.body.code).toBe('STUDENT_REQUIRED');
    });
  });

  describe('POST/DELETE /assignments', () => {
    it('thiếu trường => thông báo tiếng Việt từng trường', async () => {
      const res = await http()
        .post('/assignments')
        .set(as('teacher'))
        .send({ classId: 'abc', type: 'quiz', maxScore: -1 })
        .expect(400);
      const messages: string[] = res.body.message;
      expect(messages).toEqual(
        expect.arrayContaining([
          'Vui lòng nhập tiêu đề bài tập',
          'Lớp học không hợp lệ',
          'Loại bài không hợp lệ (chỉ nhận assignment hoặc test)',
          'Vui lòng chọn hạn nộp',
          'Điểm tối đa không được nhỏ hơn 0',
        ]),
      );
      // Không còn câu mặc định tiếng Anh của class-validator
      expect(messages.some((m) => /must be|should not be/i.test(m))).toBe(false);
    });

    it('xoá bài tập => "Đã xoá bài tập"', async () => {
      const a = nextAssignment();
      const res = await http().delete(`/assignments/${a}`).set(as('teacher')).expect(200);
      expect(res.body).toEqual({ message: 'Đã xoá bài tập', id: a });
    });
  });
});
