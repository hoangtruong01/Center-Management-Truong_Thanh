import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { ClassEntity, ClassDocument } from '../src/classes/schemas/class.schema';
import {
  Assignment,
  AssignmentDocument,
} from '../src/assignments/schemas/assignment.schema';
import {
  SUBMISSION_UNIQUE_INDEX_NAME,
  Submission,
  SubmissionDocument,
  SubmissionStatus,
} from '../src/submissions/schemas/submission.schema';
import { Grade, GradeDocument, GradeType } from '../src/grades/schemas/grade.schema';
import {
  Notification,
  NotificationDocument,
} from '../src/notifications/schemas/notification.schema';
import {
  SubmissionFile,
  SubmissionFileDocument,
} from '../src/submissions/schemas/submission-file.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

/**
 * Giao/sửa/xoá bài tập (cho app GV):
 * - Hạn nộp quá khứ: 400 ASSIGNMENT_DUE_IN_PAST (tạo mới; sửa có đổi hạn).
 * - Đã có bài nộp: không đổi lớp, không xoá (409 ASSIGNMENT_HAS_SUBMISSIONS).
 * - Đã có điểm: không đổi điểm tối đa (409 ASSIGNMENT_HAS_GRADES).
 * - Đổi hạn: báo HS/PH của lớp. Đổi lớp: lớp mới nhận "Bài tập mới".
 * - GET /assignments (GV): bài của mọi lớp đang dạy, ai tạo cũng được.
 * - GET /assignments/:id (GV/admin): kèm submissionCount, gradedCount.
 *
 * GV1 dạy 9A, 9B. GV2 dạy 8C. HS1 ở 9A (PH1 là phụ huynh), HS2 ở 9B.
 */
describe('Giao, sửa, xoá bài tập (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let assignments: Model<AssignmentDocument>;
  let submissions: Model<SubmissionDocument>;
  let grades: Model<GradeDocument>;
  let notifs: Model<NotificationDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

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
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    assignments = app.get(getModelToken(Assignment.name));
    submissions = app.get(getModelToken(Submission.name));
    grades = app.get(getModelToken(Grade.name));
    notifs = app.get(getModelToken(Notification.name));
    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const mk = async (key: string, role: UserRole, extra: Record<string, unknown> = {}) => {
      const u = await users.create({
        name: key,
        email: `${key}@am.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
        ...extra,
      });
      ids[key] = u._id.toString();
    };
    await mk('admin', UserRole.Admin);
    await mk('teacher1', UserRole.Teacher);
    await mk('teacher2', UserRole.Teacher);
    await mk('student1', UserRole.Student);
    await mk('student2', UserRole.Student);
    await mk('parent1', UserRole.Parent, { childrenIds: [ids.student1] });

    const mkClass = async (key: string, teacher: string, students: string[]) => {
      const c = await classes.create({
        name: key,
        teacherId: new Types.ObjectId(ids[teacher]),
        studentIds: students.map((s) => new Types.ObjectId(ids[s])),
      });
      ids[key] = c._id.toString();
    };
    await mkClass('c9A', 'teacher1', ['student1']);
    await mkClass('c9B', 'teacher1', ['student2']);
    await mkClass('c8C', 'teacher2', []);

    for (const key of ['admin', 'teacher1', 'teacher2', 'student1', 'parent1']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@am.test`, password: 'Test123!' })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  const create = (who: string, body: Record<string, unknown>) =>
    http()
      .post('/assignments')
      .set(as(who))
      .send({ type: 'assignment', maxScore: 10, dueDate: inDays(7), ...body });

  const createOk = async (who: string, title: string, classKey: string) =>
    (await create(who, { title, classId: ids[classKey] }).expect(201)).body._id as string;

  const addSubmission = (assignmentId: string, student: string) =>
    submissions.create({
      assignmentId: new Types.ObjectId(assignmentId),
      studentId: new Types.ObjectId(ids[student]),
      submittedAt: new Date(),
      status: SubmissionStatus.Submitted,
      content: 'Bài làm',
    });

  describe('hạn nộp phải ở tương lai', () => {
    it('POST với hạn quá khứ hoặc đúng lúc này => 400 ASSIGNMENT_DUE_IN_PAST', async () => {
      const res = await create('teacher1', {
        title: 'Hạn cũ',
        classId: ids.c9A,
        dueDate: inDays(-1),
      }).expect(400);
      expect(res.body).toMatchObject({
        statusCode: 400,
        code: 'ASSIGNMENT_DUE_IN_PAST',
        message: 'Hạn nộp phải sau thời điểm hiện tại',
      });
      expect(await assignments.countDocuments({ title: 'Hạn cũ' })).toBe(0);
    });

    it('PATCH đổi hạn sang quá khứ => 400; không đổi hạn thì sửa được dù bài đã quá hạn', async () => {
      const id = await createOk('teacher1', 'Sửa hạn', 'c9A');
      const res = await http()
        .patch(`/assignments/${id}`)
        .set(as('teacher1'))
        .send({ dueDate: inDays(-2) })
        .expect(400);
      expect(res.body.code).toBe('ASSIGNMENT_DUE_IN_PAST');

      // Bài đã quá hạn (dữ liệu cũ): sửa tiêu đề, gửi lại đúng hạn cũ vẫn được.
      const past = new Date(Date.now() - 3 * 86_400_000);
      await assignments.updateOne({ _id: id }, { dueDate: past });
      await http()
        .patch(`/assignments/${id}`)
        .set(as('teacher1'))
        .send({ title: 'Sửa hạn (mới)', dueDate: past.toISOString() })
        .expect(200);
    });
  });

  describe('GET /assignments cho giáo viên', () => {
    let byAdmin: string;
    let byTeacher2: string;

    beforeAll(async () => {
      byAdmin = await createOk('admin', 'Admin giao 9A', 'c9A');
      byTeacher2 = await createOk('teacher2', 'GV2 giao 8C', 'c8C');
    });

    it('GV thấy bài của mọi lớp đang dạy (kể cả bài admin tạo), không thấy lớp khác', async () => {
      const res = await http().get('/assignments').set(as('teacher1')).expect(200);
      const got = (res.body as { _id: string }[]).map((a) => a._id);
      expect(got).toContain(byAdmin);
      expect(got).not.toContain(byTeacher2);

      const res2 = await http().get('/assignments').set(as('teacher2')).expect(200);
      expect((res2.body as { _id: string }[]).map((a) => a._id)).toEqual([byTeacher2]);
    });

    type Counted = { _id: string; submissionCount?: number; ungradedCount?: number };
    const list = async (who: string, path = '/assignments') =>
      (await http().get(path).set(as(who)).expect(200)).body as Counted[];
    /** [số bài đã nộp, số bài chưa chấm] của một bài tập trong GET /assignments. */
    const countsOf = async (id: string) => {
      const a = (await list('teacher1')).find((x) => x._id === id);
      return [a?.submissionCount, a?.ungradedCount];
    };
    /** Hai số đó đếm từ danh sách ở màn chấm bài. */
    const countsOnScreen = async (id: string) => {
      const { body } = await http()
        .get(`/submissions/assignment/${id}`)
        .set(as('teacher1'))
        .expect(200);
      const rows = body as Array<{ graded?: boolean }>;
      return [rows.length, rows.filter((s) => !s.graded).length];
    };

    it('submissionCount, ungradedCount bằng số ở màn chấm bài; HS, PH không nhận', async () => {
      const many = await createOk('teacher1', 'Ba bài nộp', 'c9A');
      const other = await createOk('teacher1', 'Một bài nộp', 'c9A');
      const nobody = await createOk('teacher1', 'Chưa ai nộp', 'c9A');
      // student2 không thuộc lớp (đã rời lớp): màn chấm bài vẫn hiện bài đã nộp.
      const graded = await addSubmission(many, 'student1');
      await addSubmission(many, 'student2');
      await addSubmission(many, 'teacher2');
      await submissions.updateOne(
        { studentId: new Types.ObjectId(ids.teacher2) },
        { $unset: { graded: '' } },
      );
      await addSubmission(other, 'student1');
      await http()
        .post('/grades/assignment')
        .set(as('teacher1'))
        .send({ submissionId: String(graded._id), score: 0 })
        .expect(201);

      // Có điểm mà không nộp bài: không tính là một bài đã nộp.
      await grades.create({
        studentId: new Types.ObjectId(ids.student1),
        classId: new Types.ObjectId(ids.c9A),
        assignmentId: new Types.ObjectId(nobody),
        score: 8,
        maxScore: 10,
        type: GradeType.Assignment,
        gradedBy: new Types.ObjectId(ids.teacher1),
        gradedAt: new Date(),
      });

      for (const [id, expected] of [
        [many, [3, 2]],
        [other, [1, 1]],
        [nobody, [0, 0]],
      ] as const) {
        expect(await countsOf(id)).toEqual(expected);
        expect(await countsOnScreen(id)).toEqual(expected);
      }
      // Bài của admin cũng có số đếm.
      const mine = (await list('admin')).find((a) => a._id === byAdmin);
      expect([mine?.submissionCount, mine?.ungradedCount]).toEqual([0, 0]);

      for (const [who, path] of [
        ['student1', `/assignments/class/${ids.c9A}`],
        ['parent1', `/assignments/class/${ids.c9A}`],
        ['student1', '/assignments/my'],
      ]) {
        const body = JSON.stringify(await list(who, path));
        expect(body).toContain(many);
        expect(body).not.toContain('ungradedCount');
        expect(body).not.toContain('submissionCount');
      }
      await http().get('/assignments').set(as('student1')).expect(403);
      await http().get('/assignments').set(as('parent1')).expect(403);
    });

    it('nộp lại không làm tăng số bài; bài nộp trùng còn sót từ trước đếm như màn chấm bài', async () => {
      const id = await createOk('teacher1', 'Nộp hai lần', 'c9A');
      const submit = () =>
        http()
          .post('/submissions')
          .set(as('student1'))
          .send({ assignmentId: id, content: 'Bài làm' });
      await submit().expect(201);
      expect((await submit().expect(400)).body.code).toBe('ALREADY_SUBMITTED');
      expect(await countsOf(id)).toEqual([1, 1]);

      // Index tạo ngầm lúc khởi động: chờ xong mới bỏ, không thì có lúc chưa có để bỏ.
      await submissions.init();
      await submissions.collection.dropIndex(SUBMISSION_UNIQUE_INDEX_NAME);
      try {
        const copy = await addSubmission(id, 'student1');
        expect(await countsOnScreen(id)).toEqual([2, 2]);
        expect(await countsOf(id)).toEqual([2, 2]);
        await submissions.deleteOne({ _id: copy._id });
      } finally {
        await submissions.createIndexes();
      }
    });

    it('đếm bài nộp bằng đúng một lần đọc database, dù có thêm nhiều bài tập', async () => {
      const readsWhile = async (run: () => Promise<unknown>) => {
        const reads: string[] = [];
        mongoose.set('debug', (collection: string, method: string) => {
          if (['submissions', 'grades'].includes(collection)) {
            reads.push(`${collection}.${method}`);
          }
        });
        try {
          await run();
        } finally {
          mongoose.set('debug', false);
        }
        return reads;
      };
      const before = (await list('teacher1')).length;
      expect(await readsWhile(() => list('teacher1'))).toEqual(['submissions.aggregate']);

      const added: string[] = [];
      for (let i = 0; i < 5; i++) {
        added.push(await createOk('teacher1', `Thêm ${i}`, 'c9A'));
        await addSubmission(added[i], 'student1');
      }
      expect((await list('teacher1')).length).toBe(before + 5);
      expect(await readsWhile(() => list('teacher1'))).toEqual(['submissions.aggregate']);
    });

    it('GV đang dạy lớp sửa được bài người khác tạo; GV khác bị 404', async () => {
      await http()
        .patch(`/assignments/${byAdmin}`)
        .set(as('teacher1'))
        .send({ title: 'GV1 sửa bài của admin' })
        .expect(200);
      await http()
        .patch(`/assignments/${byAdmin}`)
        .set(as('teacher2'))
        .send({ title: 'GV2 không được' })
        .expect(404);
      await http().delete(`/assignments/${byAdmin}`).set(as('teacher2')).expect(404);
    });

    it('chuyển sang lớp mình không dạy => 404 (kiểm quyền lớp mới)', async () => {
      await http()
        .patch(`/assignments/${byAdmin}`)
        .set(as('teacher1'))
        .send({ classId: ids.c8C })
        .expect(404);
    });
  });

  describe('bài đã có bài nộp / đã có điểm', () => {
    let id: string;

    beforeAll(async () => {
      id = await createOk('teacher1', 'Có bài nộp', 'c9A');
      await addSubmission(id, 'student1');
    });

    it('đổi lớp => 409 ASSIGNMENT_HAS_SUBMISSIONS; lớp giữ nguyên', async () => {
      const res = await http()
        .patch(`/assignments/${id}`)
        .set(as('teacher1'))
        .send({ classId: ids.c9B })
        .expect(409);
      expect(res.body).toMatchObject({ statusCode: 409, code: 'ASSIGNMENT_HAS_SUBMISSIONS' });
      const row = await assignments.findById(id).lean();
      expect(row?.classId.toString()).toBe(ids.c9A);
    });

    it('gửi lại đúng lớp hiện tại thì không tính là đổi lớp', async () => {
      await http()
        .patch(`/assignments/${id}`)
        .set(as('teacher1'))
        .send({ classId: ids.c9A, title: 'Có bài nộp (sửa tên)' })
        .expect(200);
    });

    it('xoá => 409 kèm câu báo tiếng Việt, cả admin; bài vẫn còn', async () => {
      for (const who of ['teacher1', 'admin']) {
        const res = await http().delete(`/assignments/${id}`).set(as(who)).expect(409);
        expect(res.body).toEqual({
          statusCode: 409,
          code: 'ASSIGNMENT_HAS_SUBMISSIONS',
          message: 'Bài đã có học sinh nộp, không xoá được',
        });
      }
      expect(await assignments.countDocuments({ _id: id })).toBe(1);
    });

    it('đã có điểm: đổi điểm tối đa => 409 ASSIGNMENT_HAS_GRADES; giữ nguyên thì được', async () => {
      await grades.create({
        studentId: new Types.ObjectId(ids.student1),
        classId: new Types.ObjectId(ids.c9A),
        assignmentId: new Types.ObjectId(id),
        score: 8,
        maxScore: 10,
        type: GradeType.Assignment,
        gradedBy: new Types.ObjectId(ids.teacher1),
        gradedAt: new Date(),
      });
      const res = await http()
        .patch(`/assignments/${id}`)
        .set(as('teacher1'))
        .send({ maxScore: 20 })
        .expect(409);
      expect(res.body).toMatchObject({
        code: 'ASSIGNMENT_HAS_GRADES',
        message: 'Bài đã có điểm, không đổi được điểm tối đa',
      });
      await http()
        .patch(`/assignments/${id}`)
        .set(as('teacher1'))
        .send({ maxScore: 10 })
        .expect(200);
    });

    it('chi tiết cho GV/admin có submissionCount, gradedCount; HS không có', async () => {
      for (const who of ['teacher1', 'admin']) {
        const res = await http().get(`/assignments/${id}`).set(as(who)).expect(200);
        expect(res.body).toMatchObject({ _id: id, submissionCount: 1, gradedCount: 1 });
      }
      const res = await http().get(`/assignments/${id}`).set(as('student1')).expect(200);
      expect(res.body.submissionCount).toBeUndefined();
      expect(res.body.gradedCount).toBeUndefined();
    });

    it('điểm tối đa phải lớn hơn 0 khi tạo và khi sửa', async () => {
      const fresh = await createOk('teacher1', 'Bài điểm tối đa', 'c9A');
      for (const maxScore of [0, -1]) {
        await create('teacher1', { title: 'Sai điểm', classId: ids.c9A, maxScore }).expect(400);
        await http()
          .patch(`/assignments/${fresh}`)
          .set(as('teacher1'))
          .send({ maxScore })
          .expect(400);
      }
      await http().delete(`/assignments/${fresh}`).set(as('teacher1')).expect(200);
    });

    it('chưa có bài nộp: xoá được, đổi điểm tối đa được', async () => {
      const fresh = await createOk('teacher1', 'Chưa ai nộp', 'c9A');
      const detail = await http().get(`/assignments/${fresh}`).set(as('teacher1')).expect(200);
      expect(detail.body).toMatchObject({ submissionCount: 0, gradedCount: 0 });
      await http()
        .patch(`/assignments/${fresh}`)
        .set(as('teacher1'))
        .send({ maxScore: 20 })
        .expect(200);
      await http().delete(`/assignments/${fresh}`).set(as('teacher1')).expect(200);
    });
  });

  describe('thông báo khi đổi hạn / đổi lớp', () => {
    const notifsOf = (who: string, filter: Record<string, unknown>) =>
      notifs.find({ userId: new Types.ObjectId(ids[who]), ...filter }).lean();

    it('đổi hạn: HS và PH của lớp nhận, đúng dedupeKey/link, không ghi điểm; gửi lại cùng hạn không báo nữa', async () => {
      const id = await createOk('teacher1', 'Bài đổi hạn', 'c9A');
      const newDue = new Date(Date.now() + 10 * 86_400_000);
      newDue.setUTCSeconds(0, 0);
      await http()
        .patch(`/assignments/${id}`)
        .set(as('teacher1'))
        .send({ dueDate: newDue.toISOString() })
        .expect(200);

      const key = `assignment:due:${id}:${newDue.toISOString()}:${ids.student1}`;
      for (const who of ['student1', 'parent1']) {
        const list = await notifsOf(who, { dedupeKey: key });
        expect(list).toHaveLength(1);
        expect(list[0]).toMatchObject({
          title: 'Đổi hạn nộp bài',
          type: 'assignment',
          link: `/assignments/${id}`,
        });
        expect(list[0].body).toContain('Bài đổi hạn: hạn nộp mới ');
        expect(list[0].body).not.toMatch(/điểm/i);
      }
      // HS lớp khác không nhận.
      expect(await notifsOf('student2', { dedupeKey: { $regex: `^assignment:due:${id}` } })).toHaveLength(0);

      await http()
        .patch(`/assignments/${id}`)
        .set(as('teacher1'))
        .send({ dueDate: newDue.toISOString(), title: 'Bài đổi hạn' })
        .expect(200);
      expect(
        await notifsOf('student1', { dedupeKey: { $regex: `^assignment:due:${id}` } }),
      ).toHaveLength(1);
    });

    it('đổi lớp (chưa có bài nộp): HS lớp mới nhận "Bài tập mới"', async () => {
      const id = await createOk('teacher1', 'Bài chuyển lớp', 'c9A');
      await http()
        .patch(`/assignments/${id}`)
        .set(as('teacher1'))
        .send({ classId: ids.c9B })
        .expect(200);
      const list = await notifsOf('student2', {
        dedupeKey: `assignment:new:${id}:${ids.student2}`,
      });
      expect(list).toHaveLength(1);
      expect(list[0].link).toBe(`/assignments/${id}`);
    });
  });

  describe('xoá bài tập dọn file HS đã tải lên nhưng chưa nộp', () => {
    let dir: string;
    let files: Model<SubmissionFileDocument>;
    const prevDir = process.env.SUBMISSION_FILES_DIR;

    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), 'assignment-pending-'));
      process.env.SUBMISSION_FILES_DIR = dir;
      files = app.get(getModelToken(SubmissionFile.name));
    });

    afterAll(() => {
      if (prevDir === undefined) delete process.env.SUBMISSION_FILES_DIR;
      else process.env.SUBMISSION_FILES_DIR = prevDir;
      rmSync(dir, { recursive: true, force: true });
    });

    /** Bản ghi file chờ (hoặc đã gắn bài nộp) + file trên đĩa (onDisk = false: chỉ có bản ghi). */
    const addFile = async (
      assignmentId: string,
      opts: { onDisk?: boolean; submissionId?: Types.ObjectId } = {},
    ) => {
      const _id = new Types.ObjectId();
      const storedName = `${_id.toString()}.pdf`;
      if (opts.onDisk !== false) writeFileSync(join(dir, storedName), 'x');
      await files.create({
        _id,
        ownerId: new Types.ObjectId(ids.student1),
        assignmentId: new Types.ObjectId(assignmentId),
        storedName,
        originalName: 'bai-lam.pdf',
        mimeType: 'application/pdf',
        size: 1,
        ...(opts.submissionId ? { submissionId: opts.submissionId } : {}),
      });
      return storedName;
    };
    const onDisk = (name: string) => existsSync(join(dir, name));

    it('chưa có bài nộp: xoá bản ghi và file chờ của bài đó; bài khác giữ nguyên; file đã mất trên đĩa không gây lỗi', async () => {
      const target = await createOk('teacher1', 'Xoá kèm file chờ', 'c9A');
      const other = await createOk('teacher1', 'Bài khác', 'c9A');
      const a = await addFile(target);
      const b = await addFile(target);
      const missing = await addFile(target, { onDisk: false });
      const keep = await addFile(other);

      await http().delete(`/assignments/${target}`).set(as('teacher1')).expect(200);

      expect(await files.countDocuments({ assignmentId: new Types.ObjectId(target) })).toBe(0);
      expect([a, b, missing].map(onDisk)).toEqual([false, false, false]);
      expect(await files.countDocuments({ assignmentId: new Types.ObjectId(other) })).toBe(1);
      expect(onDisk(keep)).toBe(true);
    });

    it('đã có bài nộp: vẫn 409, không đụng file nào', async () => {
      const id = await createOk('teacher1', 'Có bài nộp và file chờ', 'c9A');
      const sub = await addSubmission(id, 'student1');
      const pending = await addFile(id);
      const attached = await addFile(id, { submissionId: sub._id });

      await http().delete(`/assignments/${id}`).set(as('admin')).expect(409);

      expect(await files.countDocuments({ assignmentId: new Types.ObjectId(id) })).toBe(2);
      expect([pending, attached].map(onDisk)).toEqual([true, true]);
    });
  });
  describe('không lộ email GV cho HS/PH', () => {
    it('HS/PH: GET /assignments/:id và /assignments/class/:id chỉ có createdBy.name', async () => {
      const id = await createOk('teacher1', 'Bài kiểm tra email', 'c9A');
      for (const who of ['student1', 'parent1']) {
        const one = await http().get(`/assignments/${id}`).set(as(who)).expect(200);
        expect(one.body.createdBy).toEqual({ _id: ids.teacher1, name: 'teacher1' });
        const list = await http().get(`/assignments/class/${ids.c9A}`).set(as(who)).expect(200);
        const row = list.body.find((a: { _id: string }) => a._id === id);
        expect(row.createdBy).toEqual({ _id: ids.teacher1, name: 'teacher1' });
        expect(JSON.stringify(one.body) + JSON.stringify(list.body)).not.toContain('teacher1@am.test');
      }
    });

    it('GV/admin vẫn nhận createdBy.email', async () => {
      const id = await createOk('teacher1', 'Bài kiểm tra email 2', 'c9A');
      for (const who of ['teacher1', 'admin']) {
        const one = await http().get(`/assignments/${id}`).set(as(who)).expect(200);
        expect(one.body.createdBy.email).toBe('teacher1@am.test');
      }
    });
  });
});
