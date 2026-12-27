/**
 * DAT-05: không trùng điểm và bài nộp khi gửi song song; script dedupe + unique index.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { Db } from 'mongodb';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { applyDedupe, planDedupe } from '../src/scripts/dedupe-records';
import { syncIndexes } from '../src/scripts/sync-indexes';

describe('DAT-05: chống trùng điểm và bài nộp (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let conn: Connection;
  let grades: Model<any>;
  let submissions: Model<any>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, Types.ObjectId> = {};
  let sheetId: Types.ObjectId;
  let assignmentId: Types.ObjectId;

  const post = (url: string, body: object, who: string) =>
    request(app.getHttpServer())
      .post(url)
      .set('Authorization', `Bearer ${tokens[who]}`)
      .send(body);
  const five = <T>(run: (i: number) => PromiseLike<T>) =>
    Promise.all(Array.from({ length: 5 }, (_, i) => run(i)));

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    conn = app.get(getConnectionToken());
    grades = app.get(getModelToken('Grade'));
    submissions = app.get(getModelToken('Submission'));
    const passwordHash = await bcrypt.hash('Test123!', 4);
    for (const [key, role] of [['gv', 'teacher'], ['hs', 'student'], ['hs2', 'student']]) {
      const u: any = await app.get<Model<any>>(getModelToken('User')).create({
        name: key, email: `${key}@d5.test`, passwordHash, role, status: 'active',
      });
      ids[key] = u._id;
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: `${key}@d5.test`, password: 'Test123!' });
      tokens[key] = res.body.accessToken;
    }
    const cls: any = await app.get<Model<any>>(getModelToken('ClassEntity')).create({
      name: 'Lớp 1', teacherId: ids.gv, studentIds: [ids.hs, ids.hs2],
    });
    ids.cls = cls._id;
    const sheet: any = await app.get<Model<any>>(getModelToken('GradingSheet')).create({
      title: 'KT 15p', classId: cls._id, teacherId: ids.gv, category: 'test_15p', maxScore: 10,
      createdBy: ids.gv, date: new Date(),
    });
    sheetId = sheet._id;
    const a: any = await app.get<Model<any>>(getModelToken('Assignment')).create({
      title: 'Bài 1', classId: cls._id, teacherId: ids.gv, createdBy: ids.gv, maxScore: 10,
      type: 'assignment', dueDate: new Date(Date.now() + 86400000),
    });
    assignmentId = a._id;
  });
  beforeEach(async () => {
    await Promise.all([grades.deleteMany({}), submissions.deleteMany({})]);
    await Promise.all([grades.createIndexes(), submissions.createIndexes()]);
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('5 request chấm bảng điểm song song cùng HS: 1 bản ghi', async () => {
    const results = await five((i) =>
      post(`/grades/sheets/${sheetId}/grade`, {
        grades: [{ studentId: String(ids.hs), score: i + 1 }],
      }, 'gv'),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    const saved: any[] = await grades.find().lean();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ maxScore: 10, type: 'manual', category: 'test_15p', gradedBy: ids.gv });
  });

  it('chấm lại bảng điểm: sửa điểm, không gửi nhận xét thì xoá nhận xét cũ', async () => {
    const send = (score: number, feedback?: string) =>
      post(`/grades/sheets/${sheetId}/grade`, {
        grades: [{ studentId: String(ids.hs), score, ...(feedback && { feedback }) }],
      }, 'gv');
    await send(5, 'Cố gắng');
    expect(await grades.findOne().lean()).toMatchObject({ score: 5, feedback: 'Cố gắng' });
    await send(0);
    const g: any = await grades.findOne().lean();
    expect(g.score).toBe(0);
    expect(g.feedback).toBeUndefined();
  });

  it('5 request nộp bài song song: 1 thành công, còn lại ALREADY_SUBMITTED', async () => {
    const results = await five(() =>
      post('/submissions', { assignmentId: String(assignmentId), content: 'Bài làm' }, 'hs'),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 400, 400, 400, 400]);
    expect(new Set(results.filter((r) => r.status === 400).map((r) => r.body.code))).toEqual(
      new Set(['ALREADY_SUBMITTED']),
    );
    expect(await submissions.countDocuments()).toBe(1);
  });

  it('5 request chấm bài nộp song song: 1 điểm, đúng 1 lần là chấm mới', async () => {
    const s = await submissions.create({
      assignmentId, studentId: ids.hs, submittedAt: new Date(), content: 'x', status: 'submitted',
    });
    const results = await five((i) =>
      post('/grades/assignment', { submissionId: String(s._id), score: i + 1 }, 'gv'),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    expect(results.filter((r) => r.body.regraded === false)).toHaveLength(1);
    expect(await grades.countDocuments()).toBe(1);
  });

  it('điểm nhập tay lẻ không bị giới hạn 1 điểm mỗi HS', async () => {
    const base = {
      studentId: ids.hs, classId: ids.cls, score: 5, maxScore: 10, type: 'manual',
      gradedBy: ids.gv, gradedAt: new Date(),
    };
    await grades.create(base);
    await grades.create(base);
    expect(await grades.countDocuments()).toBe(2);
  });

  it('dedupe: chạy thử không ghi, ghi thật giữ bản mới nhất, sau đó tạo được index', async () => {
    await Promise.all([grades.collection.dropIndexes(), submissions.collection.dropIndexes()]);
    const day = (n: number) => new Date(Date.UTC(2026, 0, n));
    const grade = (score: number, at: Date, extra: object) => ({
      classId: ids.cls, studentId: ids.hs, score, maxScore: 10, type: 'manual',
      gradedBy: ids.gv, gradedAt: at, updatedAt: at, ...extra,
    });
    await grades.collection.insertMany([
      grade(4, day(1), { gradingSheetId: sheetId }),
      grade(9, day(3), { gradingSheetId: sheetId }),
      grade(6, day(2), { gradingSheetId: sheetId }),
      grade(7, day(1), { gradingSheetId: sheetId, studentId: ids.hs2 }),
      grade(1, day(1), { assignmentId }),
      grade(2, day(2), { assignmentId }),
      grade(3, day(1), {}),
      grade(3, day(1), {}),
    ]);
    const sub = (content: string, at: Date, extra: object = {}) => ({
      assignmentId, studentId: ids.hs, content, submittedAt: at, updatedAt: at, status: 'submitted', ...extra,
    });
    await submissions.collection.insertMany([
      sub('cũ', day(1), { graded: true, grade: 8, maxScore: 10 }),
      sub('mới', day(2), { graded: false }),
    ]);

    const db = conn.db as unknown as Db;
    const blocked = await syncIndexes(conn, { checkOnly: false });
    expect(blocked.filter((r) => r.duplicates.length).map((r) => [r.modelName, r.created])).toEqual([
      ['Grade', false],
      ['Submission', false],
    ]);

    const plan = await planDedupe(db, 'grades');
    expect(plan.summary).toEqual({ records: 8, duplicateGroups: 2, toRemove: 3 });
    expect(plan.groups.flatMap((g) => g.removed.map((d) => d.score)).sort()).toEqual([1, 4, 6]);
    expect(await grades.countDocuments()).toBe(8);

    // Bản ghi bị sửa sau khi lập kế hoạch thì không xoá
    await grades.updateOne({ score: 6 }, { $set: { feedback: 'vừa sửa' } });
    expect(await applyDedupe(db, plan)).toEqual({ removed: 2, carriedOver: 0, skipped: 1 });
    expect(await applyDedupe(db, await planDedupe(db, 'grades'))).toMatchObject({ removed: 1, skipped: 0 });
    expect((await grades.find().lean()).map((g: any) => g.score).sort()).toEqual([2, 3, 3, 7, 9]);

    expect(await applyDedupe(db, await planDedupe(db, 'submissions'))).toEqual({
      removed: 1, carriedOver: 1, skipped: 0,
    });
    expect(await submissions.find().lean()).toMatchObject([
      { content: 'mới', graded: true, grade: 8, maxScore: 10 },
    ]);

    const results = await syncIndexes(conn, { checkOnly: false });
    expect(results.filter((r) => r.error || r.duplicates.length)).toEqual([]);
    const names = (await grades.collection.indexes()).map((i) => i.name);
    expect(names).toEqual(
      expect.arrayContaining(['uniq_grade_assignment_student', 'uniq_grade_sheet_student']),
    );
  });
});
