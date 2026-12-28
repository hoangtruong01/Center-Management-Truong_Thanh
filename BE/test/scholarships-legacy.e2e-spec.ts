import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as ExcelJS from 'exceljs';
import type { Db } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Branch } from '../src/branches/schemas/branch.schema';
import { ClassEntity } from '../src/classes/schemas/class.schema';
import { AppValidationPipe } from '../src/common/validation';
import { StudentScholarships } from '../src/scholarships/schemas/student-scholarships.schema';
import { ScholarshipsService } from '../src/scholarships/scholarships.service';
import { runConvertScholarships } from '../src/scripts/scholarships-convert';
import { User } from '../src/users/schemas/user.schema';
import { vnMonthKey } from '../src/utils/vn-time';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

const FEE = 1_000_000;
const NOW = vnMonthKey(new Date());

/** FIN-13 bản vá 3: form tài khoản, nhập Excel, số tài chính, script chuyển dữ liệu cũ. */
describe('Học bổng: tài khoản, tài chính, chuyển dữ liệu cũ (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<User>;
  let docs: Model<StudentScholarships>;
  let branchId: string;
  let token: string;
  let seq = 0;

  const call = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
  ) => {
    const agent = request(app.getHttpServer());
    return agent[method](path)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  };
  const get = async (path: string) =>
    (await call('get', path).expect(200)).body as Json;
  const legacy = async (extra: Partial<User> = {}) => {
    const n = ++seq;
    const user = await users.create({
      name: `HS ${n}`,
      email: `hs${n}@hbcu.test`,
      passwordHash: 'x',
      role: 'student',
      status: 'active',
      hasScholarship: true,
      scholarshipPercent: 50,
      scholarshipType: 'teacher_child',
      ...extra,
    });
    return String(user._id);
  };
  const addStudent = async (extra: Json) =>
    (
      await call('post', '/users', {
        name: 'HS mới',
        email: `moi${++seq}@hbcu.test`,
        role: 'student',
        ...extra,
      }).expect(201)
    ).body as Json;
  /** Số phải đóng của các em này trong một khoản thu mới. */
  const billed = async (ids: string[], extra: Json = {}) => {
    const cls = await app
      .get<Model<ClassEntity>>(getModelToken(ClassEntity.name))
      .create({
        name: `Lớp ${++seq}`,
        subject: 'Toán',
        fee: FEE,
        teacherId: new Types.ObjectId(),
        studentIds: ids.map((id) => new Types.ObjectId(id)),
        status: 'active',
      });
    const { body } = await call('post', '/payment-requests/class', {
      classId: String(cls._id),
      title: 'Học phí',
      periodKey: NOW,
      scholarshipCapPercent: 100,
      ...extra,
    }).expect(201);
    const id = String(body.classRequest._id);
    const { students } = await get(`/payment-requests/class/${id}/students`);
    const amounts = ids.map(
      (s) =>
        students.find((r: Json) => String(r.studentId._id) === s).finalAmount,
    );
    return { id, amounts };
  };
  const overview = async () =>
    (await get('/payments/admin/finance-overview')).summary as Json;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();
    users = app.get(getModelToken(User.name));
    await users.init(); // chờ tạo xong index, có unique email
    docs = app.get(getModelToken(StudentScholarships.name));
    const branch = await app
      .get<Model<Branch>>(getModelToken(Branch.name))
      .create({ name: 'Cơ sở 1', address: 'Hà Nội' });
    branchId = String(branch._id);
    await users.create({
      name: 'Quản trị',
      email: 'admin@hbcu.test',
      passwordHash: await bcrypt.hash('Test123!', 4),
      role: 'admin',
      status: 'active',
    });
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@hbcu.test', password: 'Test123!' })
      .expect(201);
    token = res.body.accessToken;
  }, 60000);

  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  describe('tạo tài khoản và nhập Excel', () => {
    const FIELDS = {
      hasScholarship: true,
      scholarshipType: 'poor_family',
      scholarshipPercent: 70,
    };

    it('POST /users có học bổng: phản hồi như cũ, có ngay bản ghi học bổng và người cấp', async () => {
      const user = await addStudent(FIELDS);
      expect(user).toMatchObject(FIELDS);
      const { current } = await get(`/scholarships/student/${user._id}`);
      expect(current).toMatchObject({
        type: { name: 'Hộ nghèo' },
        value: 70,
        legacy: false,
        status: 'active',
        createdBy: { name: 'Quản trị' },
        reason: 'Nhập khi tạo tài khoản',
      });
      const { history } = await get(`/scholarships/${current._id}`);
      expect(history.map((h: Json) => h.action)).toEqual(['grant']);
      expect((await billed([user._id])).amounts).toEqual([300_000]);
    });

    it('không có học bổng, hoặc 0%: không tạo bản ghi', async () => {
      for (const extra of [
        {},
        { hasScholarship: true, scholarshipPercent: 0 },
      ]) {
        const user = await addStudent(extra);
        expect(await docs.countDocuments({ _id: user._id })).toBe(0);
        expect((await billed([user._id])).amounts).toEqual([FEE]);
      }
    });

    it('ghi học bổng lỗi: tài khoản vẫn tạo được và vẫn được giảm', async () => {
      jest
        .spyOn(app.get(ScholarshipsService), 'adoptProfile')
        .mockRejectedValueOnce(new Error('mất kết nối'));
      const user = await addStudent(FIELDS);
      expect(await docs.countDocuments({ _id: user._id })).toBe(0);
      expect((await billed([user._id])).amounts).toEqual([300_000]);
    });

    const importRows = async (...rows: string[][]) => {
      const workbook = new ExcelJS.Workbook();
      workbook
        .addWorksheet('HS')
        .addRows([
          [
            'Họ tên',
            'Email',
            'Học bổng',
            'Loại học bổng',
            'Phần trăm học bổng',
          ],
          ...rows,
        ]);
      const res = await request(app.getHttpServer())
        .post('/imports/users')
        .set('Authorization', `Bearer ${token}`)
        .field('role', 'student')
        .field('branchId', branchId)
        .attach('file', Buffer.from(await workbook.xlsx.writeBuffer()), {
          filename: 'hs.xlsx',
          contentType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        })
        .expect(201);
      return res.body as Json;
    };

    it('nhập file: học bổng ghi vào cùng chỗ', async () => {
      expect(
        await importRows(
          ['Lê Nhập An', 'nhap1@hbcu.test', 'Có', 'Con giáo viên', '40%'],
          ['Lê Nhập Bình', 'nhap2@hbcu.test', '', '', ''],
        ),
      ).toMatchObject({ successful: 2, failed: 0 });
      const list = await get('/scholarships?page=1&q=le%20nhap');
      expect(list.items).toEqual([
        expect.objectContaining({
          student: expect.objectContaining({ name: 'Lê Nhập An' }),
          type: expect.objectContaining({ name: 'Con giáo viên' }),
          value: 40,
          legacy: false,
          reason: 'Nhập từ file Excel',
        }),
      ]);
    });

    it('em đã có học bổng kiểu mới: nhập lại file thì dòng đó báo trùng, học bổng giữ nguyên', async () => {
      const user = await addStudent(FIELDS);
      const before = await docs.findById(user._id).lean();
      expect(
        await importRows(['HS mới', user.email, 'Có', 'Con mồ côi', '100%']),
      ).toMatchObject({ successful: 0, failed: 1 });
      expect(await docs.findById(user._id).lean()).toEqual(before);
      expect((await billed([user._id])).amounts).toEqual([300_000]);
    });

    it('em đã có học bổng kiểu mới: sửa mức ở form cũ thì khoản thu và lịch sử theo mức mới', async () => {
      const user = await addStudent({});
      const { body } = await call('post', '/scholarships', {
        studentId: user._id,
        typeId: '5c0000000000000000000002',
        mode: 'amount',
        value: 200_000,
        fromPeriod: NOW,
        toPeriod: NOW,
        reason: 'Hoàn cảnh khó khăn',
      }).expect(201);
      expect((await billed([user._id])).amounts).toEqual([800_000]);
      const res = await call('patch', `/users/${user._id}`, {
        hasScholarship: true,
        scholarshipType: 'poor_family',
        scholarshipPercent: 60,
      }).expect(200);
      expect(res.body.scholarshipPercent).toBe(60);
      const detail = await get(`/scholarships/${body.scholarship._id}`);
      expect(detail).toMatchObject({
        mode: 'percent',
        value: 60,
        toPeriod: NOW,
      });
      expect(detail.history.map((h: Json) => h.action)).toEqual([
        'grant',
        'update',
      ]);
      expect((await billed([user._id])).amounts).toEqual([400_000]);
    });
  });

  describe('sửa hồ sơ của em còn học bổng kiểu cũ', () => {
    it('đổi phần trăm: chuyển sang bản ghi, có lịch sử, khoản thu theo mức mới', async () => {
      const id = await legacy();
      const res = await call('patch', `/users/${id}`, {
        hasScholarship: true,
        scholarshipType: 'teacher_child',
        scholarshipPercent: 80,
      }).expect(200);
      expect(res.body).toMatchObject({
        hasScholarship: true,
        scholarshipPercent: 80,
      });
      const { history } = await get(`/scholarships/${id}`);
      expect(history.map((h: Json) => h.action)).toEqual(['convert', 'update']);
      expect((await billed([id])).amounts).toEqual([200_000]);
    });

    it('tắt học bổng rồi bật lại', async () => {
      const id = await legacy();
      const off = await call('patch', `/users/${id}`, {
        hasScholarship: false,
        scholarshipPercent: 0,
      }).expect(200);
      expect(off.body.hasScholarship).toBe(false);
      expect((await billed([id])).amounts).toEqual([FEE]);
      const on = await call('patch', `/users/${id}`, {
        hasScholarship: true,
        scholarshipType: 'orphan',
        scholarshipPercent: 100,
      }).expect(200);
      expect(on.body).toMatchObject({
        scholarshipType: 'orphan',
        scholarshipPercent: 100,
      });
      expect((await billed([id])).amounts).toEqual([0]);
    });

    it('hồ sơ bật học bổng 0%: tắt được, nhập phần trăm thì thành học bổng', async () => {
      const id = await legacy({ scholarshipPercent: 0 });
      const off = await call('patch', `/users/${id}`, {
        hasScholarship: false,
      }).expect(200);
      expect(off.body.hasScholarship).toBe(false);
      const on = await call('patch', `/users/${id}`, {
        hasScholarship: true,
        scholarshipPercent: 20,
      }).expect(200);
      expect(on.body).toMatchObject({
        hasScholarship: true,
        scholarshipPercent: 20,
      });
      expect((await billed([id])).amounts).toEqual([800_000]);
    });
  });

  it('tài chính: học bổng bằng tổng đã giảm của khoản có hiệu lực, doanh thu không đổi', async () => {
    const [half, free] = [
      await legacy(),
      await legacy({ scholarshipPercent: 100 }),
    ];
    const before = await overview();
    const added = async () => {
      const now = await overview();
      expect(now.totalRevenue).toBe(before.totalRevenue);
      return now.scholarshipAmount - before.scholarshipAmount;
    };
    const active = await billed([half, free]);
    expect(await added()).toBe(1_500_000);
    // Chờ duyệt thì chưa tính, duyệt xong mới tính.
    const waiting = await billed([half, free], { scholarshipCapPercent: 10 });
    expect(await added()).toBe(1_500_000);
    await call(
      'patch',
      `/payment-requests/class/${waiting.id}/exception/approve`,
    ).expect(200);
    expect(await added()).toBe(3_000_000);
    // Huỷ khoản thu: khoản 0đ còn ghi "đã đóng" cũng không tính.
    await call('delete', `/payment-requests/class/${active.id}`, {
      reason: 'Tạo nhầm lớp',
    }).expect(200);
    expect(await added()).toBe(1_500_000);
  });

  describe('script chuyển dữ liệu cũ', () => {
    const run = (apply: boolean) =>
      runConvertScholarships(docs.db.db as unknown as Db, { apply });

    it('chạy thử không ghi; ghi thật giữ nguyên mức giảm; chạy lại không đổi gì', async () => {
      await Promise.all([
        docs.deleteMany({}),
        users.deleteMany({ role: 'student' }),
      ]);
      const typed = await legacy({
        scholarshipPercent: 30,
        scholarshipType: 'orphan' as User['scholarshipType'],
      });
      const untyped = await legacy({ scholarshipType: undefined });
      const archived = await legacy({ archivedAt: new Date() });
      const zero = await legacy({ scholarshipPercent: 0 });
      const off = await legacy({ hasScholarship: false });
      const odd = await legacy();
      await users.collection.updateOne(
        { _id: new Types.ObjectId(odd) },
        { $set: { scholarshipPercent: 150 } },
      );
      const edited = await legacy();
      await call('patch', `/scholarships/${edited}`, {
        value: 10,
        reason: 'Giảm mức hỗ trợ',
      }).expect(200);
      const editedDoc = await docs.findById(edited).lean();
      const live = [typed, untyped, edited, zero, off];
      const before = (await billed(live)).amounts;
      expect(before).toEqual([700_000, 500_000, 900_000, FEE, FEE]);
      const profiles = await users
        .find({ role: 'student' })
        .sort({ _id: 1 })
        .lean();

      const dry = await run(false);
      const counts = {
        profiles: 6,
        alreadyConverted: 1,
        toConvert: 3,
        zeroPercent: 1,
        invalid: 1,
      };
      expect(dry).toMatchObject({
        mode: 'dry-run',
        summary: { ...counts, written: 0 },
      });
      expect(dry.invalid.map((r) => r.studentId)).toEqual([odd]);
      expect(await docs.countDocuments()).toBe(1);

      // Lần chạy trước dừng giữa chừng: đã chuyển được một em.
      const real = await run(true);
      expect(real.summary).toEqual({ ...counts, written: 3 });
      await docs.deleteOne({ _id: untyped });
      expect((await run(true)).summary).toMatchObject({
        toConvert: 1,
        written: 1,
      });
      expect((await run(true)).summary).toMatchObject({
        toConvert: 0,
        alreadyConverted: 4,
        written: 0,
      });

      // Hồ sơ và học bổng admin đã sửa giữ nguyên, học phí không đổi.
      expect(
        await users.find({ role: 'student' }).sort({ _id: 1 }).lean(),
      ).toEqual(profiles);
      expect(await docs.findById(edited).lean()).toEqual(editedDoc);
      expect((await billed(live)).amounts).toEqual(before);
      const { current } = await get(`/scholarships/student/${typed}`);
      expect(current).toMatchObject({
        _id: typed,
        legacy: false,
        value: 30,
        type: { name: 'Con mồ côi' },
        fromPeriod: null,
        toPeriod: null,
        reason: 'Chuyển từ dữ liệu cũ',
      });
      expect(
        (await get(`/scholarships/student/${untyped}`)).current.type,
      ).toBeNull();
      expect(await docs.countDocuments({ _id: archived })).toBe(1);
      // Bản ghi do script tạo sửa tiếp được qua API.
      await call('patch', `/scholarships/${typed}`, {
        value: 45,
        reason: 'Tăng mức hỗ trợ',
      }).expect(200);
      expect((await billed([typed])).amounts).toEqual([550_000]);
    });
  });
});
