import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { ClassEntity, ClassDocument } from '../src/classes/schemas/class.schema';
import { Session, SessionDocument } from '../src/sessions/schemas/session.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

const DAY = 24 * 3600 * 1000;
const MIN = 60 * 1000;

/**
 * POST /sessions/check-conflict + classId: HS của lớp trùng lịch lớp khác (studentConflicts).
 *
 * Lớp X (GV A): An, Bình, Em, Chi, Dũng.
 * Lớp Y (GV B): An, Bình (vào từ lâu), Em (vào 2 ngày trước).
 * Lớp Z (GV C): Chi.  Lớp W (GV B): Dũng đã rời lớp (không còn trong studentIds).
 */
describe('Sessions check-conflict: trùng lịch học sinh (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let sessions: Model<SessionDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const now = Date.now();

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const oid = (key: string) => new Types.ObjectId(ids[key]);

  /** Khung giờ bắt đầu sau `day` ngày + `startMin` phút, dài `lenMin` phút. */
  const range = (day: number, startMin: number, lenMin: number) => {
    const start = new Date(now + day * DAY + startMin * MIN);
    return { start, end: new Date(start.getTime() + lenMin * MIN) };
  };
  const iso = (r: { start: Date; end: Date }) => ({
    startTime: r.start.toISOString(),
    endTime: r.end.toISOString(),
  });

  const insertSession = async (
    classKey: string | null,
    r: { start: Date; end: Date },
    extra: Record<string, unknown> = {},
  ) => {
    const s = await sessions.create({
      ...(classKey ? { classId: oid(classKey) } : {}),
      startTime: r.start,
      endTime: r.end,
      status: 'approved',
      createdBy: oid('admin'),
      ...extra,
    });
    return s._id.toString();
  };

  const check = (who: string, body: Record<string, unknown>) =>
    http().post('/sessions/check-conflict').set(as(who)).send(body);

  type Item = { studentId: string; studentName: string; sessions?: Array<Record<string, unknown>> };
  const studentIdsOf = (body: { studentConflicts: { items: Item[] } }) =>
    body.studentConflicts.items.map((i) => i.studentId).sort();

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

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));
    sessions = app.get<Model<SessionDocument>>(getModelToken(Session.name));

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const people: Array<[string, string, UserRole]> = [
      ['admin', 'Quản trị', UserRole.Admin],
      ['teacherA', 'GV A', UserRole.Teacher],
      ['teacherB', 'GV Bảo', UserRole.Teacher],
      ['teacherC', 'GV C', UserRole.Teacher],
      ['an', 'Nguyễn An', UserRole.Student],
      ['binh', 'Trần Bình', UserRole.Student],
      ['em', 'Lê Em', UserRole.Student],
      ['chi', 'Phạm Chi', UserRole.Student],
      ['dung', 'Võ Dũng', UserRole.Student],
    ];
    const created = await users.create(
      people.map(([key, name, role]) => ({
        name,
        email: `${key.toLowerCase()}@student-conflict.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
      })),
    );
    people.forEach(([key], i) => (ids[key] = created[i]._id.toString()));

    const enrolled = (keys: string[], at: Record<string, number> = {}) =>
      keys.map((k) => ({
        studentId: oid(k),
        enrolledAt: new Date(now - (at[k] ?? 365) * DAY),
        enrolledAtSource: 'exact',
      }));
    const mkClass = (name: string, teacher: string, keys: string[], at?: Record<string, number>) =>
      classes.create({
        name,
        teacherId: oid(teacher),
        studentIds: keys.map(oid),
        enrollments: enrolled(keys, at),
      });
    const xKeys = ['an', 'binh', 'em', 'chi', 'dung'];
    ids.X = (await mkClass('Toán X', 'teacherA', xKeys))._id.toString();
    ids.Y = (await mkClass('Anh Y', 'teacherB', ['an', 'binh', 'em'], { em: 2 }))._id.toString();
    ids.Z = (await mkClass('Lý Z', 'teacherC', ['chi']))._id.toString();
    ids.W = (await mkClass('Hoá W', 'teacherB', []))._id.toString();

    for (const key of ['admin', 'teacherA']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key.toLowerCase()}@student-conflict.test`, password: 'Test123!' })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('không gửi classId: response giữ nguyên như trước (không có studentConflicts)', async () => {
    const r = range(3, 0, 90);
    await insertSession('Y', r);
    const res = await check('admin', { teacherId: ids.teacherA, ...iso(r) }).expect(201);
    expect(Object.keys(res.body).sort()).toEqual(['conflicts', 'hasConflict']);
    expect(res.body.hasConflict).toBe(false);
  });

  it('admin: HS trùng buổi đã duyệt của lớp khác, có đủ chi tiết; hasConflict vẫn chỉ tính GV', async () => {
    const mine = range(4, 18 * 60, 90); // 18:00–19:30
    const other = range(4, 18 * 60 + 30, 90); // 18:30–20:00
    const ySession = await insertSession('Y', other);
    await insertSession('W', other); // Dũng đã rời W: không tính
    const res = await check('admin', { teacherId: ids.teacherA, classId: ids.X, ...iso(mine) }).expect(201);

    expect(res.body.hasConflict).toBe(false);
    expect(res.body.conflicts).toEqual([]);
    expect(res.body.studentConflicts.total).toBe(3);
    // Sắp theo tên tiếng Việt
    expect(res.body.studentConflicts.items.map((i: Item) => i.studentName)).toEqual([
      'Lê Em',
      'Nguyễn An',
      'Trần Bình',
    ]);
    const an = res.body.studentConflicts.items.find((i: Item) => i.studentId === ids.an);
    expect(an.sessions).toEqual([
      {
        sessionId: ySession,
        classId: ids.Y,
        className: 'Anh Y',
        teacherName: 'GV Bảo',
        startTime: other.start.toISOString(),
        endTime: other.end.toISOString(),
        status: 'approved',
      },
    ]);
  });

  it('buổi chờ duyệt của lớp khác vẫn tính, status "pending"', async () => {
    const r = range(5, 0, 60);
    await insertSession('Z', r, { status: 'pending' });
    const res = await check('admin', { classId: ids.X, ...iso(r) }).expect(201);
    expect(studentIdsOf(res.body)).toEqual([ids.chi]);
    expect(res.body.studentConflicts.items[0].sessions[0].status).toBe('pending');
  });

  it('buổi đã huỷ, buổi chỉ chạm giờ, buổi không có lớp: không tính', async () => {
    const r = range(6, 10 * 60, 60);
    await insertSession('Y', r, { status: 'cancelled' });
    await insertSession('Y', range(6, 9 * 60, 60)); // kết thúc đúng lúc buổi mới bắt đầu
    await insertSession('Y', range(6, 11 * 60, 60)); // bắt đầu đúng lúc buổi mới kết thúc
    await insertSession(null, r, { teacherId: oid('teacherB') });
    const res = await check('admin', { classId: ids.X, ...iso(r) }).expect(201);
    expect(res.body.studentConflicts).toEqual({ total: 0, items: [] });
  });

  it('excludeSessionId bỏ qua buổi đó', async () => {
    const r = range(7, 0, 60);
    const id = await insertSession('Y', r);
    const res = await check('admin', { classId: ids.X, excludeSessionId: id, ...iso(r) }).expect(201);
    expect(res.body.studentConflicts.total).toBe(0);
  });

  it('mốc vào lớp: buổi lớp kia trước ngày HS vào lớp đó thì không tính', async () => {
    const r = range(-5, 0, 60); // 5 ngày trước; Em vào Y 2 ngày trước
    await insertSession('Y', r);
    const res = await check('admin', { classId: ids.X, ...iso(r) }).expect(201);
    expect(studentIdsOf(res.body)).toEqual([ids.an, ids.binh].sort());
  });

  it('GV: chỉ nhận studentId, studentName; không có tên lớp, GV hay giờ của buổi trùng', async () => {
    const r = range(8, 0, 60);
    await insertSession('Y', r);
    const res = await check('teacherA', { classId: ids.X, ...iso(r) }).expect(201);
    expect(res.body.studentConflicts.total).toBe(3);
    for (const item of res.body.studentConflicts.items) {
      expect(Object.keys(item).sort()).toEqual(['studentId', 'studentName']);
    }
  });

  it('GV gửi classId lớp không dạy: 404 NOT_FOUND cho cả request', async () => {
    const res = await check('teacherA', { classId: ids.Y, ...iso(range(9, 0, 60)) }).expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });

  it('admin có classId, không có teacherId: 201, bỏ phần GV; không có cả hai: 400', async () => {
    const r = range(10, 0, 60);
    const res = await check('admin', { classId: ids.X, ...iso(r) }).expect(201);
    expect(res.body.hasConflict).toBe(false);
    expect(res.body.conflicts).toEqual([]);
    expect(res.body.studentConflicts).toEqual({ total: 0, items: [] });
    await check('admin', iso(r)).expect(400);
  });

  it('GV cũng trùng: hasConflict true và vẫn có studentConflicts', async () => {
    const r = range(11, 0, 60);
    await insertSession('X', r, { teacherId: oid('teacherA') });
    await insertSession('Z', r);
    const res = await check('admin', { teacherId: ids.teacherA, classId: ids.X, ...iso(r) }).expect(201);
    expect(res.body.hasConflict).toBe(true);
    expect(studentIdsOf(res.body)).toEqual([ids.chi]);
  });

  it('mỗi HS trả tối đa 5 buổi; total đếm HS chứ không đếm buổi', async () => {
    const day = 12;
    for (let i = 0; i < 7; i++) await insertSession('Z', range(day, i * 60, 50));
    const res = await check('admin', { classId: ids.X, ...iso(range(day, 0, 7 * 60)) }).expect(201);
    expect(res.body.studentConflicts.total).toBe(1);
    const sessionsOfChi = res.body.studentConflicts.items[0].sessions;
    expect(sessionsOfChi).toHaveLength(5);
    const starts = sessionsOfChi.map((s: { startTime: string }) => s.startTime);
    expect(starts).toEqual([...starts].sort());
  });

  it('classId sai định dạng: 400', async () => {
    await check('admin', { classId: 'abc', ...iso(range(13, 0, 60)) }).expect(400);
  });
});
