import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'fs';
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
 * Học sinh tải file bài nộp lên (POST /submissions/upload), nộp kèm fileUrls,
 * và quyền tải file (GET /submissions/files/:id).
 * Lớp 1: GV A, HS 1, HS 3, PH 1. Lớp 2: GV B, HS 2, PH 2.
 */
describe('Submissions: tải file bài nộp (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let storageDir: string;
  const tokens: Record<string, string> = {};
  const a1: string[] = []; // bài tập lớp 1
  let a2 = ''; // bài tập lớp 2
  let nextA = 0;
  const nextAssignment = () => a1[nextA++];

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(32)]);

  const upload = (
    who: string,
    assignmentId: string | undefined,
    file?: { buf: Buffer; name: string; type: string },
  ) => {
    const req = http().post('/submissions/upload').set(as(who));
    if (assignmentId !== undefined) req.field('assignmentId', assignmentId);
    if (file) req.attach('file', file.buf, { filename: file.name, contentType: file.type });
    return req;
  };
  const pdf = (name = 'Bài làm Toán.pdf') => ({ buf: PDF, name, type: 'application/pdf' });

  beforeAll(async () => {
    storageDir = mkdtempSync(join(tmpdir(), 'sub-files-'));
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
      email: `${key}@upload.test`,
      passwordHash,
      role,
      status: UserStatus.Active,
      ...extra,
    });
    const [admin, teacherA, teacherB, student1, student2, student3] = await users.create([
      mk('admin', UserRole.Admin),
      mk('teacherA', UserRole.Teacher),
      mk('teacherB', UserRole.Teacher),
      mk('student1', UserRole.Student),
      mk('student2', UserRole.Student),
      mk('student3', UserRole.Student),
    ]);
    await users.create([
      mk('parent1', UserRole.Parent, { childrenIds: [student1._id.toString()] }),
      mk('parent2', UserRole.Parent, { childrenIds: [student2._id.toString()] }),
    ]);
    void admin;

    const [c1, c2] = await classes.create([
      { name: 'Lớp 1', teacherId: teacherA._id, studentIds: [student1._id, student3._id] },
      { name: 'Lớp 2', teacherId: teacherB._id, studentIds: [student2._id] },
    ]);
    const due = new Date(Date.now() + 7 * 86_400_000);
    const base = { type: AssignmentType.Assignment, dueDate: due, maxScore: 10 };
    const created = await assignments.create(
      Array.from({ length: 10 }, (_, i) => ({
        ...base,
        title: `L1 bài ${i + 1}`,
        classId: c1._id,
        createdBy: teacherA._id,
      })),
    );
    created.forEach((a) => a1.push(a._id.toString()));
    const [other] = await assignments.create([
      { ...base, title: 'L2 bài', classId: c2._id, createdBy: teacherB._id },
    ]);
    a2 = other._id.toString();

    for (const key of [
      'admin', 'teacherA', 'teacherB', 'student1', 'student2', 'student3', 'parent1', 'parent2',
    ]) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@upload.test`, password: 'Test123!' })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
    if (storageDir) rmSync(storageDir, { recursive: true, force: true });
  });

  describe('tải lên', () => {
    it('học sinh tải PDF tên tiếng Việt; file lưu ngoài /uploads', async () => {
      const res = await upload('student1', nextAssignment(), pdf()).expect(201);
      expect(res.body.fileUrl).toMatch(/^\/submissions\/files\/[a-f0-9]{24}$/);
      expect(res.body.fileName).toBe('Bài làm Toán.pdf');
      expect(res.body.mimeType).toBe('application/pdf');
      expect(res.body.size).toBe(PDF.length);
      expect(res.body.storedName).toBeUndefined();
      expect(readdirSync(storageDir)).toContain(`${res.body._id}.pdf`);
    });

    it('chỉ học sinh: giáo viên, phụ huynh, admin => 403', async () => {
      for (const who of ['teacherA', 'parent1', 'admin']) {
        await upload(who, a1[0], pdf()).expect(403);
      }
    });

    it('bài tập của lớp khác hoặc không tồn tại => 404', async () => {
      await upload('student1', a2, pdf()).expect(404);
      await upload('student1', '6650f0f0f0f0f0f0f0f0f0f0', pdf()).expect(404);
    });

    it('thiếu file, thiếu hoặc sai mã bài tập => 400', async () => {
      const noFile = await upload('student1', a1[0]).expect(400);
      expect(noFile.body.message).toBe('Vui lòng chọn file để tải lên');
      await upload('student1', undefined, pdf()).expect(400);
      await upload('student1', 'abc', pdf()).expect(400);
    });

    it('loại file không nhận hoặc nội dung không khớp đuôi => 400', async () => {
      const exe = await upload('student1', a1[0], {
        buf: Buffer.from('MZ\x90\x00'),
        name: 'virus.exe',
        type: 'application/octet-stream',
      }).expect(400);
      expect(exe.body.message).toMatch(/^Loại file không được hỗ trợ/);
      // HTML đổi đuôi .pdf
      await upload('student1', a1[0], {
        buf: Buffer.from('<html><script>alert(1)</script></html>'),
        name: 'bai.pdf',
        type: 'application/pdf',
      }).expect(400);
      // Ảnh PNG nhưng khai là PDF
      await upload('student1', a1[0], { buf: PNG, name: 'bai.pdf', type: 'application/pdf' }).expect(400);
      // Đuôi .png nhưng MIME là HTML
      await upload('student1', a1[0], { buf: PNG, name: 'anh.png', type: 'text/html' }).expect(400);
    });

    it('ảnh PNG và file Word hợp lệ', async () => {
      await upload('student1', a1[0], { buf: PNG, name: 'anh.png', type: 'image/png' }).expect(201);
      const docx = await upload('student1', a1[0], {
        buf: DOCX,
        name: 'bai.docx',
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }).expect(201);
      expect(docx.body.fileName).toBe('bai.docx');
    });

    it('file quá 10 MB => 413 tiếng Việt', async () => {
      const big = Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]);
      const res = await upload('student1', a1[0], { buf: big, name: 'lon.pdf', type: 'application/pdf' });
      expect(res.status).toBe(413);
      expect(res.body.message).toBe('File quá lớn. Tối đa 10 MB');
    });

    it('gửi file sai tên trường => 400 tiếng Việt', async () => {
      const res = await http()
        .post('/submissions/upload')
        .set(as('student1'))
        .field('assignmentId', a1[0])
        .attach('files', PDF, { filename: 'a.pdf', contentType: 'application/pdf' })
        .expect(400);
      expect(res.body.message).toBe('Mỗi lần chỉ tải 1 file, gửi trong trường "file"');
    });

    it('tối đa 10 file chưa nộp cho một bài tập', async () => {
      const a = nextAssignment();
      for (let i = 0; i < 10; i++) await upload('student3', a, pdf(`f${i}.pdf`)).expect(201);
      const res = await upload('student3', a, pdf('f10.pdf')).expect(400);
      expect(res.body.message).toMatch(/10 file chưa nộp/);
    });

    it('upload bị từ chối ở bất kỳ bước nào không để lại file trên đĩa', async () => {
      const full = nextAssignment();
      for (let i = 0; i < 10; i++) await upload('student3', full, pdf(`g${i}.pdf`)).expect(201);
      const before = readdirSync(storageDir).sort();

      await upload('teacherA', a1[0], pdf()).expect(403);
      await upload('student1', a2, pdf()).expect(404);
      await upload('student1', 'abc', pdf()).expect(400);
      await upload('student1', a1[0], {
        buf: Buffer.from('MZ\x90\x00'),
        name: 'virus.exe',
        type: 'application/octet-stream',
      }).expect(400);
      await upload('student1', a1[0], { buf: PNG, name: 'bai.pdf', type: 'application/pdf' }).expect(400);
      const big = Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]);
      expect(
        (await upload('student1', a1[0], { buf: big, name: 'lon.pdf', type: 'application/pdf' })).status,
      ).toBe(413);
      await http()
        .post('/submissions/upload')
        .set(as('student1'))
        .field('assignmentId', a1[0])
        .attach('files', PDF, { filename: 'a.pdf', contentType: 'application/pdf' })
        .expect(400);
      await upload('student3', full, pdf('g10.pdf')).expect(400);

      expect(readdirSync(storageDir).sort()).toEqual(before);
    });
  });

  describe('nộp bài kèm file và quyền tải file', () => {
    let assignment = '';
    let fileUrl = '';

    beforeAll(async () => {
      assignment = nextAssignment();
      const res = await upload('student1', assignment, pdf('Bài tập về nhà.pdf')).expect(201);
      fileUrl = res.body.fileUrl;
    });

    it('chưa nộp: chỉ chủ file và admin tải được', async () => {
      const own = await http()
        .get(fileUrl)
        .set(as('student1'))
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(own.headers['content-type']).toMatch(/^application\/pdf/);
      expect(own.headers['content-disposition']).toMatch(/^inline;/);
      expect(own.headers['content-disposition']).toContain(
        `filename*=UTF-8''${encodeURIComponent('Bài tập về nhà.pdf')}`,
      );
      expect(own.headers['x-content-type-options']).toBe('nosniff');
      expect(Buffer.from(own.body as Buffer).equals(PDF)).toBe(true);
      await http().get(fileUrl).set(as('admin')).expect(200);
      for (const who of ['teacherA', 'parent1', 'student3', 'teacherB']) {
        await http().get(fileUrl).set(as(who)).expect(404);
      }
    });

    it('chưa đăng nhập => 401', async () => {
      await http().get(fileUrl).expect(401);
    });

    it('học sinh khác không dùng được file của bạn để nộp', async () => {
      const res = await http()
        .post('/submissions')
        .set(as('student3'))
        .send({ assignmentId: assignment, fileUrls: [fileUrl] })
        .expect(400);
      expect(res.body.message).toBe('File đính kèm không hợp lệ. Hãy tải file lên lại cho bài tập này');
    });

    it('file của bài tập khác không gắn được vào bài này', async () => {
      const other = nextAssignment();
      await http()
        .post('/submissions')
        .set(as('student1'))
        .send({ assignmentId: other, fileUrls: [fileUrl] })
        .expect(400);
    });

    it('nộp bài kèm file đã tải lên', async () => {
      const res = await http()
        .post('/submissions')
        .set(as('student1'))
        .send({ assignmentId: assignment, content: 'Em nộp bài', fileUrls: [fileUrl] })
        .expect(201);
      expect(res.body.fileUrls).toEqual([fileUrl]);
      expect(res.body.fileUrl).toBe(fileUrl);
      const expected = {
        fileUrl,
        fileName: 'Bài tập về nhà.pdf',
        mimeType: 'application/pdf',
        size: PDF.length,
      };
      expect(res.body.files).toEqual([expected]);
      // GET chi tiết (GV) và danh sách của HS trả cùng files
      const one = await http().get(`/submissions/${res.body._id}`).set(as('teacherA')).expect(200);
      expect(one.body.files).toEqual([expected]);
      const mine = await http().get('/assignments/my').set(as('student1')).expect(200);
      const item = (mine.body.items as { submission: { _id: string; files: unknown[] } | null }[]).find(
        (i) => i.submission?._id === res.body._id,
      );
      expect(item?.submission?.files).toEqual([expected]);
    });

    it('đã nộp: HS, PH của con, GV lớp, admin tải được; người ngoài 404', async () => {
      for (const who of ['student1', 'parent1', 'teacherA', 'admin']) {
        await http().get(fileUrl).set(as(who)).expect(200);
      }
      for (const who of ['student3', 'student2', 'parent2', 'teacherB']) {
        await http().get(fileUrl).set(as(who)).expect(404);
      }
    });

    it('file đã nộp không dùng lại được, không xoá được', async () => {
      const other = nextAssignment();
      await http()
        .post('/submissions')
        .set(as('student1'))
        .send({ assignmentId: other, fileUrls: [fileUrl] })
        .expect(400);
      const del = await http().delete(fileUrl).set(as('student1')).expect(400);
      expect(del.body.message).toBe('File đã nằm trong bài nộp, không xoá được');
    });

    it('đã nộp bài thì không tải thêm file', async () => {
      const res = await upload('student1', assignment, pdf()).expect(400);
      expect(res.body.message).toBe('Bạn đã nộp bài tập này, không tải thêm file được');
    });

    it('id file sai hoặc không tồn tại => 404', async () => {
      await http().get('/submissions/files/abc').set(as('admin')).expect(404);
      await http().get('/submissions/files/6650f0f0f0f0f0f0f0f0f0f0').set(as('admin')).expect(404);
    });
  });

  describe('xoá file chưa nộp', () => {
    it('chỉ chủ file xoá được; file biến mất khỏi đĩa', async () => {
      const a = a1[0];
      const up = await upload('student1', a, pdf('xoa.pdf')).expect(201);
      const url = up.body.fileUrl as string;
      await http().delete(url).set(as('student3')).expect(404);
      await http().delete(url).set(as('teacherA')).expect(403);
      await http().delete(url).set(as('student1')).expect(200, { deleted: true });
      expect(existsSync(join(storageDir, `${up.body._id}.pdf`))).toBe(false);
      await http().get(url).set(as('student1')).expect(404);
    });
  });
});
