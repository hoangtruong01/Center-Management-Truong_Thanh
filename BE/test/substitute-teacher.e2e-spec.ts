import './marking-always-open';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import {
  Attendance,
  AttendanceDocument,
} from '../src/attendance/schemas/attendance.schema';
import {
  ClassDocument,
  ClassEntity,
} from '../src/classes/schemas/class.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import {
  Session,
  SessionDocument,
} from '../src/sessions/schemas/session.schema';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { vnDateKey, vnDateTime } from '../src/utils/vn-time';

const DAY = 24 * 3600 * 1000;
const PASSWORD = 'Test123!';

/**
 * ATT-05: GV dạy thay.
 * Lớp Toán của GV chính: HS an, bình, chi (đã lưu trữ). Ngày mai có 2 buổi:
 *  - 18:00 GV chính dạy, 19:30 GV thay dạy.
 * Hôm qua có buổi đã kết thúc do GV thay dạy. GV khác dạy lớp Văn ở cơ sở 2.
 */
describe('GV dạy thay (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let sessions: Model<SessionDocument>;
  let attendances: Model<AttendanceDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const oid = (k: string) => new Types.ObjectId(ids[k]);
  const tomorrow = vnDateKey(new Date(Date.now() + DAY));
  const yesterday = vnDateKey(new Date(Date.now() - DAY));

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const classes = app.get<Model<ClassDocument>>(
      getModelToken(ClassEntity.name),
    );
    sessions = app.get<Model<SessionDocument>>(getModelToken(Session.name));
    attendances = app.get<Model<AttendanceDocument>>(
      getModelToken(Attendance.name),
    );

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (
      name: string,
      role: UserRole,
      extra: Record<string, unknown> = {},
    ) => ({
      name,
      email: `${name}@sub-test.com`,
      // Mỗi người một số: users.phone có unique index.
      phone: `0900-${name}`,
      passwordHash,
      role,
      status: UserStatus.Active,
      ...extra,
    });
    const created = await users.create([
      mk('admin', UserRole.Admin),
      mk('chinh', UserRole.Teacher),
      mk('thay', UserRole.Teacher),
      mk('khac', UserRole.Teacher),
      mk('an', UserRole.Student, {
        studentCode: 'HS0001',
        parentPhone: '0911111111',
      }),
      mk('binh', UserRole.Student, { studentCode: 'HS0002' }),
      mk('chi', UserRole.Student, {
        studentCode: 'HS0003',
        archivedAt: new Date(Date.now() - 10 * DAY),
      }),
    ]);
    for (const u of created) ids[u.name] = u._id.toString();

    ids.branch1 = new Types.ObjectId().toString();
    ids.branch2 = new Types.ObjectId().toString();
    const studentIds = [oid('an'), oid('binh'), oid('chi')];
    const [toan, van] = await classes.create([
      {
        name: 'Toán',
        teacherId: oid('chinh'),
        branchId: oid('branch1'),
        studentIds,
        enrollments: studentIds.map((studentId) => ({
          studentId,
          enrolledAt: new Date(Date.now() - 365 * DAY),
          enrolledAtSource: 'exact' as const,
        })),
      },
      {
        name: 'Văn',
        teacherId: oid('khac'),
        branchId: oid('branch2'),
        studentIds: [oid('an')],
      },
    ]);
    ids.toan = toan._id.toString();
    ids.van = van._id.toString();

    const mkSession = (
      classId: Types.ObjectId,
      day: string,
      from: string,
      to: string,
      teacher: string,
    ) => ({
      classId,
      teacherId: oid(teacher),
      startTime: vnDateTime(day, from),
      endTime: vnDateTime(day, to),
      status: 'approved',
      createdBy: oid('admin'),
    });
    const docs = await sessions.create([
      mkSession(toan._id, tomorrow, '18:00', '19:30', 'chinh'),
      mkSession(toan._id, tomorrow, '19:30', '21:00', 'thay'),
      mkSession(toan._id, yesterday, '00:10', '00:20', 'thay'),
      mkSession(van._id, tomorrow, '08:00', '09:00', 'khac'),
    ]);
    [ids.sChinh, ids.sThay, ids.sCu, ids.sVan] = docs.map((d) =>
      d._id.toString(),
    );

    for (const key of ['admin', 'chinh', 'thay', 'khac', 'an']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@sub-test.com`, password: PASSWORD })
        .expect(201);
      tokens[key] = (res.body as { accessToken: string }).accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  afterEach(() => attendances.deleteMany({}));

  type Roster = {
    sessionId: string;
    students: Array<Record<string, unknown>>;
  };
  const roster = async (who: string, session: string) =>
    (
      await http()
        .get(`/attendance/session/${ids[session]}/students`)
        .set(as(who))
        .expect(200)
    ).body as Roster;

  describe('GET /attendance/session/:id/students', () => {
    it.each(['admin', 'chinh', 'thay'])(
      '%s thấy HS của lớp, chỉ có tên và mã, chưa điểm danh thì status null',
      async (who) => {
        expect(await roster(who, 'sThay')).toEqual({
          sessionId: ids.sThay,
          marking: expect.any(Object),
          locked: false,
          lockedAt: expect.any(String),
          autoAbsentAt: expect.any(String),
          students: [
            {
              _id: ids.an,
              name: 'an',
              studentCode: 'HS0001',
              status: null,
              source: null,
              leave: null,
            },
            {
              _id: ids.binh,
              name: 'binh',
              studentCode: 'HS0002',
              status: null,
              source: null,
              leave: null,
            },
          ],
        });
      },
    );

    it('trả trạng thái đã điểm danh của đúng buổi đó', async () => {
      await http()
        .post('/attendance')
        .set(as('thay'))
        .send({ sessionId: ids.sThay, studentId: ids.binh, status: 'late' })
        .expect(201);
      const mine = await roster('thay', 'sThay');
      expect(mine.students.map((s) => [s.name, s.status, s.source])).toEqual([
        ['an', null, null],
        ['binh', 'late', 'manual'],
      ]);
      const other = await roster('chinh', 'sChinh');
      expect(other.students.map((s) => s.status)).toEqual([null, null]);
    });

    it('buổi đã kết thúc: HS chưa điểm danh là vắng tự động, không ghi vào DB', async () => {
      const res = await roster('thay', 'sCu');
      expect(res.students.map((s) => [s.name, s.status, s.source])).toEqual([
        ['an', 'absent', 'auto'],
        ['binh', 'absent', 'auto'],
      ]);
      expect(await attendances.countDocuments()).toBe(0);
    });

    it('HS đã lưu trữ chỉ hiện ở buổi đã có điểm danh của em đó', async () => {
      await attendances.create({
        sessionId: oid('sCu'),
        studentId: oid('chi'),
        status: 'present',
        markedBy: oid('thay'),
      });
      const res = await roster('thay', 'sCu');
      expect(res.students.map((s) => s.name)).toEqual(['an', 'binh', 'chi']);
      expect(res.students[2].status).toBe('present');
    });

    it('GV dạy thay không xem được buổi khác của lớp; GV không liên quan => 404', async () => {
      const get = (who: string, id: string) =>
        http().get(`/attendance/session/${id}/students`).set(as(who));
      await get('thay', ids.sChinh).expect(404);
      await get('khac', ids.sThay).expect(404);
      await get('thay', 'abc').expect(404);
      await get('admin', new Types.ObjectId().toString()).expect(404);
      await get('an', ids.sThay).expect(403);
    });
  });

  describe('POST /attendance/timetable của GV dạy thay khi ngày có nhiều buổi', () => {
    const mark = (who: string, startTime?: string) =>
      http()
        .post('/attendance/timetable')
        .set(as(who))
        .send({
          classId: ids.toan,
          date: vnDateTime(tomorrow, '12:00').toISOString(),
          records: [{ studentId: ids.an, status: 'present' }],
          ...(startTime ? { startTime } : {}),
        });
    type Marked = { sessionId: string; matchedBy: string };

    it.each([undefined, '19:30', '19:00'])(
      'gửi giờ %s: ghi vào buổi được gán, không gắn cờ cần xem lại',
      async (startTime) => {
        const res = await mark('thay', startTime).expect(201);
        const body = res.body as Marked;
        expect(body.sessionId).toBe(ids.sThay);
        expect(body.matchedBy).toBe(
          startTime === '19:30' ? 'exact' : 'fallback',
        );
        const session = await sessions.findById(ids.sThay).lean();
        expect(session?.needsReview).toBeFalsy();
      },
    );

    it('gửi đúng giờ buổi của GV chính => 404, không ghi vào buổi nào', async () => {
      await mark('thay', '18:00').expect(404);
      expect(await attendances.countDocuments()).toBe(0);
    });

    it('GV chính giữ quyền ở cả hai buổi', async () => {
      const a = await mark('chinh', '18:00').expect(201);
      expect((a.body as Marked).sessionId).toBe(ids.sChinh);
      const b = await mark('chinh', '19:30').expect(201);
      expect((b.body as Marked).sessionId).toBe(ids.sThay);
    });

    it('GV không được gán buổi nào trong ngày => 404, không tạo buổi', async () => {
      const before = await sessions.countDocuments();
      await mark('khac', '18:00').expect(404);
      await mark('khac').expect(404);
      expect(await sessions.countDocuments()).toBe(before);
    });
  });

  describe('GET /sessions/schedule?teacherId=', () => {
    const list = async (who: string, query: Record<string, string>) => {
      const res = await http()
        .get('/sessions/schedule')
        .query({
          startDate: new Date(Date.now() - 7 * DAY).toISOString(),
          endDate: new Date(Date.now() + 7 * DAY).toISOString(),
          ...query,
        })
        .set(as(who))
        .expect(200);
      return (res.body as Array<{ _id: string }>).map((s) => s._id).sort();
    };
    const of = (...keys: string[]) => keys.map((k) => ids[k]).sort();

    it('admin lọc GV dạy thay: thấy buổi dạy thay, giống lịch chính GV đó thấy', async () => {
      const seen = await list('admin', { teacherId: ids.thay });
      expect(seen).toEqual(of('sThay', 'sCu'));
      expect(seen).toEqual(await list('thay', {}));
    });

    it('admin lọc GV của lớp: thấy mọi buổi của lớp, kể cả buổi người khác dạy thay', async () => {
      const seen = await list('admin', { teacherId: ids.chinh });
      expect(seen).toEqual(of('sChinh', 'sThay', 'sCu'));
      expect(seen).toEqual(await list('chinh', {}));
    });

    it('kèm lớp hoặc cơ sở thì chỉ còn buổi khớp cả hai', async () => {
      expect(
        await list('admin', { teacherId: ids.thay, classId: ids.toan }),
      ).toEqual(of('sThay', 'sCu'));
      expect(
        await list('admin', { teacherId: ids.thay, classId: ids.van }),
      ).toEqual([]);
      expect(
        await list('admin', { teacherId: ids.thay, branchId: ids.branch1 }),
      ).toEqual(of('sThay', 'sCu'));
      expect(
        await list('admin', { teacherId: ids.thay, branchId: ids.branch2 }),
      ).toEqual([]);
      expect(await list('admin', { branchId: ids.branch2 })).toEqual(
        of('sVan'),
      );
      expect(
        await list('admin', { branchId: ids.branch2, classId: ids.toan }),
      ).toEqual([]);
    });

    it('buổi không gắn lớp của GV vẫn hiện khi lọc theo GV và cơ sở', async () => {
      const own = await sessions.create({
        teacherId: oid('thay'),
        title: 'Họp',
        startTime: vnDateTime(tomorrow, '06:00'),
        endTime: vnDateTime(tomorrow, '07:00'),
        status: 'approved',
        createdBy: oid('admin'),
      });
      try {
        const query = { teacherId: ids.thay, branchId: ids.branch1 };
        expect(await list('admin', query)).toContain(own._id.toString());
        expect(await list('admin', { branchId: ids.branch1 })).not.toContain(
          own._id.toString(),
        );
      } finally {
        await sessions.deleteOne({ _id: own._id });
      }
    });

    it('GV gửi teacherId hoặc classId của người khác vẫn chỉ thấy buổi của mình', async () => {
      expect(await list('thay', { teacherId: ids.chinh })).toEqual(
        of('sThay', 'sCu'),
      );
      expect(await list('thay', { classId: ids.toan })).toEqual(
        of('sThay', 'sCu'),
      );
      expect(await list('khac', { classId: ids.toan })).toEqual([]);
    });
  });
});
