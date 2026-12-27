/**
 * GET /attendance/alerts (HS vắng kéo dài) và GET /attendance/class-summary (tỉ lệ chuyên
 * cần theo lớp). Buổi chưa điểm danh tính vắng (như bản ghi tạm), chỉ từ ngày vào lớp.
 */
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
  Session,
  SessionDocument,
} from '../src/sessions/schemas/session.schema';
import {
  Attendance,
  AttendanceDocument,
} from '../src/attendance/schemas/attendance.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { vnDateKey } from '../src/utils/vn-time';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

type AlertItem = {
  studentId: string;
  studentName: string;
  parentPhone?: string | null;
  classId: string;
  reasons: string[];
  consecutiveAbsences: number;
  absent: number;
  total: number;
  absentRate: number;
  attendanceRate: number;
  lastAbsentAt: string | null;
};
type AlertsBody = {
  total: number;
  byClass: Array<{ classId: string; className: string; count: number }>;
  items: AlertItem[];
  thresholds: Record<string, number>;
  windowDays: number;
};
type SummaryItem = {
  classId: string;
  sessions: number;
  students: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  total: number;
  rate: number | null;
  studentStats?: Array<{
    studentId: string;
    present: number;
    late: number;
    absent: number;
    excused: number;
    total: number;
    rate: number | null;
  }>;
};

describe('Cảnh báo vắng + tỉ lệ chuyên cần theo lớp (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let userModel: Model<UserDocument>;
  let classModel: Model<ClassDocument>;
  let sessionModel: Model<SessionDocument>;
  let attendanceModel: Model<AttendanceDocument>;

  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const branch1 = new Types.ObjectId();
  const branch2 = new Types.ObjectId();
  const now = Date.now();

  const http = () => request(app.getHttpServer());
  const get = (who: string, url: string) =>
    http().get(url).set('Authorization', `Bearer ${tokens[who]}`);

  const enrolled = (studentKeys: string[], at = now - 365 * DAY) =>
    studentKeys.map((k) => ({
      studentId: new Types.ObjectId(ids[k]),
      enrolledAt: new Date(at),
      enrolledAtSource: 'exact' as const,
    }));

  const mkClass = async (
    key: string,
    teacherKey: string,
    branchId: Types.ObjectId,
    studentKeys: string[],
    extra: Record<string, unknown> = {},
  ) => {
    const c = await classModel.create({
      name: key,
      teacherId: new Types.ObjectId(ids[teacherKey]),
      branchId,
      studentIds: studentKeys.map((k) => new Types.ObjectId(ids[k])),
      enrollments: enrolled(studentKeys),
      ...extra,
    });
    ids[key] = c._id.toString();
  };

  /** Buổi đã duyệt bắt đầu `daysAgo` ngày trước (1 giờ). */
  const mkSession = async (classKey: string, daysAgo: number) =>
    (
      await sessionModel.create({
        classId: new Types.ObjectId(ids[classKey]),
        startTime: new Date(now - daysAgo * DAY),
        endTime: new Date(now - daysAgo * DAY + HOUR),
        status: 'approved',
        createdBy: new Types.ObjectId(ids.admin),
      })
    )._id;

  const mark = (
    sessionId: Types.ObjectId,
    studentKey: string,
    status: 'present' | 'absent' | 'late' | 'excused',
  ) =>
    attendanceModel.create({
      sessionId,
      studentId: new Types.ObjectId(ids[studentKey]),
      status,
      source: 'manual',
      markedBy: new Types.ObjectId(ids.admin),
    });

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
    app.useGlobalPipes(new ValidationPipe());
    await app.init();

    userModel = app.get(getModelToken(User.name));
    classModel = app.get(getModelToken(ClassEntity.name));
    sessionModel = app.get(getModelToken(Session.name));
    attendanceModel = app.get(getModelToken(Attendance.name));
    await attendanceModel.init();

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const mk = async (key: string, role: UserRole, extra = {}) => {
      const u = await userModel.create({
        name: key,
        email: `${key.toLowerCase()}@alerts.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
        ...extra,
      });
      ids[key] = u._id.toString();
    };
    await mk('admin', UserRole.Admin);
    await mk('teacherA', UserRole.Teacher, { branchId: branch1 });
    await mk('teacherB', UserRole.Teacher, { branchId: branch2 });
    for (let i = 1; i <= 7; i++) {
      await mk(`s${i}`, UserRole.Student, {
        studentCode: `HS00${i}`,
        parentPhone: `09000000${i}`,
      });
    }
    for (const key of ['admin', 'teacherA', 'teacherB', 's1']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key.toLowerCase()}@alerts.test`, password: 'Test123!' });
      tokens[key] = res.body.accessToken;
      expect(tokens[key]).toBeTruthy();
    }

    // A1 (GV A, chi nhánh 1): 5 buổi trong 30 ngày + 1 buổi cũ 40 ngày trước.
    await mkClass('A1', 'teacherA', branch1, ['s1', 's2', 's3', 's4']);
    const a1: Types.ObjectId[] = [];
    for (const d of [10, 8, 6, 4, 2]) a1.push(await mkSession('A1', d));
    const a1Old = await mkSession('A1', 40);
    // s1: P A E A A -> chuỗi 3 (buổi có phép bỏ qua, không cắt), vắng 3/5 = 60%.
    const plan: Record<string, Array<'present' | 'absent' | 'excused'>> = {
      s1: ['present', 'absent', 'excused', 'absent', 'absent'],
      // s2: vắng 1/5 = 20% nhưng chưa đủ 2 buổi vắng -> không cảnh báo.
      s2: ['present', 'present', 'present', 'present', 'absent'],
      // s3: chuỗi 2, vắng 2/5 = 40% -> chỉ theo tỉ lệ.
      s3: ['present', 'present', 'present', 'absent', 'absent'],
    };
    for (const [k, statuses] of Object.entries(plan)) {
      for (let i = 0; i < statuses.length; i++) await mark(a1[i], k, statuses[i]);
    }
    // s4: không có bản ghi nào -> vắng tạm cả 5 buổi.
    await mark(a1Old, 's2', 'absent'); // ngoài 30 ngày: không tính

    // A2 (GV A, chi nhánh 1): 11 buổi. s5 vào lớp sau buổi đầu -> 10 buổi, vắng 2 = 20%
    // (đúng ngưỡng). s6 đủ 11 buổi, vắng 2 = 18.2% -> không cảnh báo.
    await mkClass('A2', 'teacherA', branch1, ['s5', 's6']);
    const a2: Types.ObjectId[] = [];
    for (let d = 25; d >= 5; d -= 2) a2.push(await mkSession('A2', d));
    await classModel.updateOne(
      { _id: ids.A2, 'enrollments.studentId': new Types.ObjectId(ids.s5) },
      { $set: { 'enrollments.$.enrolledAt': new Date(now - 24 * DAY) } },
    );
    for (let i = 0; i < a2.length; i++) {
      const absentAt = i === 3 || i === 7;
      if (i > 0) await mark(a2[i], 's5', absentAt ? 'absent' : 'present');
      await mark(a2[i], 's6', absentAt ? 'absent' : 'present');
    }

    // A3: lớp không hoạt động, s4 vắng -> không vào danh sách mặc định.
    await mkClass('A3', 'teacherA', branch1, ['s4'], { status: 'inactive' });
    for (const d of [5, 3, 1]) await mkSession('A3', d);
    // A4: lớp hoạt động, chưa có buổi -> rate null.
    await mkClass('A4', 'teacherA', branch1, []);

    // B1 (GV B, chi nhánh 2): s7 không điểm danh 3 buổi -> chuỗi 3, 100%.
    await mkClass('B1', 'teacherB', branch2, ['s7']);
    for (const d of [9, 6, 3]) await mkSession('B1', d);
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('GET /attendance/alerts', () => {
    it('admin: đúng HS, đúng lý do, sắp xếp đúng, có parentPhone', async () => {
      const res = await get('admin', '/attendance/alerts');
      expect(res.status).toBe(200);
      const body = res.body as AlertsBody;
      expect(body.windowDays).toBe(30);
      expect(body.thresholds).toEqual({
        consecutiveAbsences: 3,
        absentRatePercent: 20,
        minAbsences: 2,
      });
      // Có "consecutive" trước; rồi absentRate giảm dần; bằng nhau thì vắng gần nhất trước.
      expect(body.items.map((i) => i.studentName)).toEqual([
        's4',
        's7',
        's1',
        's3',
        's5',
      ]);
      expect(body.total).toBe(5);

      const by = Object.fromEntries(body.items.map((i) => [i.studentName, i]));
      expect(by.s1).toMatchObject({
        reasons: ['consecutive', 'rate'],
        consecutiveAbsences: 3,
        absent: 3,
        total: 5,
        absentRate: 60,
        attendanceRate: 20,
        parentPhone: '090000001',
      });
      expect(by.s3).toMatchObject({ reasons: ['rate'], consecutiveAbsences: 2 });
      expect(by.s4).toMatchObject({ consecutiveAbsences: 5, absentRate: 100 });
      // Ranh giới: 2/10 = 20% (từ ngày vào lớp) -> có; s6 2/11 = 18.2% -> không.
      expect(by.s5).toMatchObject({ reasons: ['rate'], absent: 2, total: 10, absentRate: 20 });
      expect(by.s6).toBeUndefined();
      expect(by.s2).toBeUndefined();
      // A3 không hoạt động: s4 chỉ có 1 dòng (lớp A1).
      expect(body.items.filter((i) => i.studentName === 's4')).toHaveLength(1);

      expect(body.byClass).toEqual([
        { classId: ids.A1, className: 'A1', count: 3 },
        { classId: ids.A2, className: 'A2', count: 1 },
        { classId: ids.B1, className: 'B1', count: 1 },
      ]);
    });

    it('HS chưa có SĐT phụ huynh: admin nhận số tài khoản PH đã liên kết, GV vẫn không thấy', async () => {
      const mkParent = async (key: string, extra: Record<string, unknown>) =>
        userModel.create({
          name: key,
          email: `${key}@alerts.test`,
          passwordHash: 'x',
          role: UserRole.Parent,
          status: UserStatus.Active,
          ...extra,
        });
      const setPhone = (key: string, parentPhone: string) =>
        userModel.updateOne({ _id: ids[key] }, { parentPhone });
      for (const key of ['s1', 's3', 's4']) await setPhone(key, ' ');
      // s1: PH đã lưu trữ và PH chưa có số bị bỏ qua. s3: liên kết qua email. s4: không có PH.
      await mkParent('ph0', { childrenIds: [ids.s1], phone: '0999', archivedAt: new Date() });
      await mkParent('ph1', { childrenIds: [ids.s1] });
      await mkParent('ph2', { childrenIds: [ids.s1, ids.s7], phone: '0912' });
      await mkParent('ph3', { childrenIds: [ids.s1], phone: '0913' });
      await mkParent('ph4', { childEmail: 's3@alerts.test', phone: '0914' });
      const res = await get('admin', '/attendance/alerts');
      const phones = Object.fromEntries(
        (res.body as AlertsBody).items.map((i) => [i.studentName, i.parentPhone]),
      );
      expect(phones).toEqual({
        s1: '0912',
        s3: '0914',
        s4: null,
        s5: '090000005',
        s7: '090000007', // đã có số ghi ở HS thì giữ số đó
      });
      const teacher = await get('teacherA', '/attendance/alerts');
      expect(JSON.stringify(teacher.body)).not.toMatch(/parentPhone|0912|0914/);
      await userModel.deleteMany({ role: UserRole.Parent });
      for (const key of ['s1', 's3', 's4']) {
        await setPhone(key, `09000000${key.slice(1)}`);
      }
    });

    it('HS đã lưu trữ: không còn trong cảnh báo, không bị tính vắng từ lúc lưu trữ', async () => {
      // s1: vắng thật rồi mới lưu trữ. s4: lưu trữ trước mọi buổi, chưa từng điểm danh.
      const archive = (key: string, archivedAt: Date) =>
        userModel.updateOne({ _id: ids[key] }, { archivedAt });
      const names = async () =>
        ((await get('admin', '/attendance/alerts')).body as AlertsBody).items.map(
          (i) => i.studentName,
        );
      expect(await names()).toEqual(expect.arrayContaining(['s1', 's4', 's5']));
      await archive('s1', new Date(now));
      await archive('s4', new Date(now - 365 * DAY));
      expect(await names()).toContain('s5');
      expect(await names()).not.toEqual(expect.arrayContaining(['s1']));
      expect(await names()).not.toEqual(expect.arrayContaining(['s4']));
      const stats = await get(
        'admin',
        `/attendance/class-summary?classId=${ids.A1}&perStudent=1`,
      );
      expect(
        stats.body.items[0].studentStats.find(
          (s: { studentId: string }) => s.studentId === ids.s4,
        ),
      ).toMatchObject({ total: 0, absent: 0, rate: null });
      await userModel.updateMany(
        { _id: { $in: [ids.s1, ids.s4] } },
        { $unset: { archivedAt: 1 } },
      );
    });

    it('limit=1: chỉ 1 dòng nhưng total và byClass vẫn tính toàn bộ', async () => {
      const res = await get('admin', '/attendance/alerts?limit=1');
      const body = res.body as AlertsBody;
      expect(body.items).toHaveLength(1);
      expect(body.items[0].studentName).toBe('s4');
      expect(body.total).toBe(5);
      expect(body.byClass.reduce((n, c) => n + c.count, 0)).toBe(5);
    });

    it('limit ngoài khoảng: kẹp lại, không báo lỗi', async () => {
      const zero = await get('admin', '/attendance/alerts?limit=0');
      expect(zero.status).toBe(200);
      expect((zero.body as AlertsBody).items).toHaveLength(1);
      const big = await get('admin', '/attendance/alerts?limit=999');
      expect((big.body as AlertsBody).items).toHaveLength(5);
      const junk = await get('admin', '/attendance/alerts?limit=abc');
      expect(junk.status).toBe(200);
      expect((junk.body as AlertsBody).items).toHaveLength(5);
    });

    it('GV: chỉ lớp mình dạy, không có trường parentPhone', async () => {
      const res = await get('teacherA', '/attendance/alerts');
      expect(res.status).toBe(200);
      const body = res.body as AlertsBody;
      expect(body.items.map((i) => i.studentName).sort()).toEqual([
        's1',
        's3',
        's4',
        's5',
      ]);
      for (const item of body.items) {
        expect(Object.prototype.hasOwnProperty.call(item, 'parentPhone')).toBe(false);
      }
      expect(body.byClass.map((c) => c.classId).sort()).toEqual(
        [ids.A1, ids.A2].sort(),
      );
    });

    it('classId lớp không dạy / sai định dạng: 404 có code', async () => {
      for (const classId of [ids.B1, 'abc', new Types.ObjectId().toString()]) {
        const res = await get('teacherA', `/attendance/alerts?classId=${classId}`);
        expect(res.status).toBe(404);
        expect(res.body).toMatchObject({
          code: 'NOT_FOUND',
          message: 'Không tìm thấy dữ liệu',
        });
      }
    });

    it('classId lớp mình / lớp không hoạt động khi chỉ định rõ', async () => {
      const own = await get('teacherA', `/attendance/alerts?classId=${ids.A2}`);
      expect((own.body as AlertsBody).items.map((i) => i.studentName)).toEqual(['s5']);
      const inactive = await get('admin', `/attendance/alerts?classId=${ids.A3}`);
      expect(inactive.status).toBe(200);
      expect((inactive.body as AlertsBody).items.map((i) => i.studentName)).toEqual([
        's4',
      ]);
    });

    it('admin lọc chi nhánh; chi nhánh sai định dạng -> 403', async () => {
      const res = await get('admin', `/attendance/alerts?branchId=${branch2}`);
      expect((res.body as AlertsBody).items.map((i) => i.studentName)).toEqual(['s7']);
      const all = await get('admin', '/attendance/alerts?branchId=ALL');
      expect((all.body as AlertsBody).total).toBe(5);
      const bad = await get('admin', '/attendance/alerts?branchId=xyz');
      expect(bad.status).toBe(403);
      // GV truyền chi nhánh khác: chỉ thu hẹp, ra rỗng.
      const other = await get('teacherA', `/attendance/alerts?branchId=${branch2}`);
      expect((other.body as AlertsBody).total).toBe(0);
    });

    it('HS không được gọi', async () => {
      expect((await get('s1', '/attendance/alerts')).status).toBe(403);
      expect((await get('s1', '/attendance/class-summary')).status).toBe(403);
    });
  });

  describe('GET /attendance/class-summary', () => {
    const summary = async (who: string, qs = '') => {
      const res = await get(who, `/attendance/class-summary${qs}`);
      expect(res.status).toBe(200);
      return res.body as { from: string; to: string; items: SummaryItem[] };
    };

    it('admin: 30 ngày mặc định, tính cả buổi chưa điểm danh; lớp chưa có buổi -> null', async () => {
      const body = await summary('admin');
      const by = Object.fromEntries(body.items.map((i) => [i.classId, i]));
      // A1: 5 buổi × 4 HS = 20 lượt; có mặt 8, vắng 11 (s4 vắng tạm 5), có phép 1.
      expect(by[ids.A1]).toMatchObject({
        sessions: 5,
        students: 4,
        present: 8,
        absent: 11,
        excused: 1,
        late: 0,
        total: 20,
        rate: 40,
      });
      // A2: s5 10 lượt (vào sau buổi đầu) + s6 11 lượt.
      expect(by[ids.A2]).toMatchObject({ sessions: 11, total: 21, absent: 4, rate: 81 });
      expect(by[ids.A4]).toMatchObject({ sessions: 0, total: 0, rate: null });
      expect(by[ids.A3]).toBeUndefined(); // không hoạt động
      expect(by[ids.B1]).toMatchObject({ total: 3, absent: 3, rate: 0 });
      expect(Date.now() - Date.parse(body.from)).toBeGreaterThan(29 * DAY);
    });

    it('from/to theo ngày VN; ngày sai -> 400 có code', async () => {
      const day = vnDateKey(new Date(now - 40 * DAY));
      const body = await summary('admin', `?classId=${ids.A1}&from=${day}&to=${day}`);
      // Buổi 40 ngày trước: s2 vắng thật, 3 HS còn lại vắng tạm.
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).toMatchObject({ sessions: 1, total: 4, absent: 4, rate: 0 });

      const bad = await get('admin', '/attendance/class-summary?from=not-a-date');
      expect(bad.status).toBe(400);
      expect(bad.body.code).toBe('ATTENDANCE_INVALID_DATE');
    });

    it('GV: chỉ lớp mình dạy; lớp khác -> 404 có code', async () => {
      const body = await summary('teacherA');
      expect(body.items.map((i) => i.classId).sort()).toEqual(
        [ids.A1, ids.A2, ids.A4].sort(),
      );
      const res = await get('teacherA', `/attendance/class-summary?classId=${ids.B1}`);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('NOT_FOUND');
    });

    it('perStudent=1: số theo từng HS của lớp, cùng cửa sổ 30 ngày', async () => {
      const body = await summary('admin', `?classId=${ids.A1}&perStudent=1`);
      expect(body.items).toHaveLength(1);
      const by = Object.fromEntries(
        (body.items[0].studentStats ?? []).map((s) => [s.studentId, s]),
      );
      expect(Object.keys(by).sort()).toEqual([ids.s1, ids.s2, ids.s3, ids.s4].sort());
      // s1: P A E A A.
      expect(by[ids.s1]).toEqual({
        studentId: ids.s1,
        present: 1,
        late: 0,
        absent: 3,
        excused: 1,
        total: 5,
        rate: 20,
      });
      // s2: buổi vắng 40 ngày trước nằm ngoài cửa sổ.
      expect(by[ids.s2]).toMatchObject({ present: 4, absent: 1, total: 5, rate: 80 });
      // s4: chưa điểm danh buổi nào -> vắng tạm cả 5.
      expect(by[ids.s4]).toMatchObject({ present: 0, absent: 5, total: 5, rate: 0 });
      // Tổng theo HS khớp số của lớp.
      const sum = Object.values(by).reduce((n, s) => n + s.total, 0);
      expect(sum).toBe(body.items[0].total);

      // Không có perStudent: giữ nguyên hình dạng cũ.
      const plain = await summary('admin', `?classId=${ids.A1}`);
      expect(plain.items[0].studentStats).toBeUndefined();
    });

    it('perStudent: HS vào lớp giữa chừng không bị tính vắng trước ngày vào', async () => {
      const body = await summary('admin', `?classId=${ids.A2}&perStudent=1`);
      const by = Object.fromEntries(
        (body.items[0].studentStats ?? []).map((s) => [s.studentId, s]),
      );
      // s5 vào sau buổi đầu: 10 lượt, vắng 2. s6 đủ 11 lượt, vắng 2.
      expect(by[ids.s5]).toMatchObject({ total: 10, absent: 2, present: 8, rate: 80 });
      expect(by[ids.s6]).toMatchObject({ total: 11, absent: 2, present: 9, rate: 82 });

      // Chỉ xét ngày buổi đầu (trước khi s5 vào lớp): s5 không có lượt nào -> rate null.
      const day = vnDateKey(new Date(now - 25 * DAY));
      const early = await summary(
        'admin',
        `?classId=${ids.A2}&perStudent=1&from=${day}&to=${day}`,
      );
      const s5 = early.items[0].studentStats?.find((s) => s.studentId === ids.s5);
      expect(s5).toMatchObject({ total: 0, absent: 0, rate: null });
    });

    it('perStudent không kèm classId -> 400 có code', async () => {
      const res = await get('admin', '/attendance/class-summary?perStudent=1');
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('ATTENDANCE_PER_STUDENT_NEEDS_CLASS');
    });

    it('perStudent: GV lớp khác -> 404 có code, không lộ số HS', async () => {
      const res = await get(
        'teacherA',
        `/attendance/class-summary?classId=${ids.B1}&perStudent=1`,
      );
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('NOT_FOUND');
      expect(res.body.items).toBeUndefined();

      const own = await summary('teacherA', `?classId=${ids.A1}&perStudent=1`);
      expect(own.items[0].studentStats).toHaveLength(4);
    });
  });
});
