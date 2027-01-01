import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import * as ExcelJS from 'exceljs';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { ClassEntity, ClassDocument } from '../src/classes/schemas/class.schema';
import { Branch, BranchDocument } from '../src/branches/schemas/branch.schema';
import {
  ClassPaymentRequest,
  ClassPaymentRequestDocument,
  ClassPaymentRequestStatus,
} from '../src/payment-requests/schemas/class-payment-request.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestDocument,
  StudentPaymentRequestStatus,
} from '../src/payment-requests/schemas/student-payment-request.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { addDaysToDateKey, vnDateKey, vnDateTime } from '../src/utils/vn-time';
import { daysOverdue } from '../src/reports/tuition-debt-report.service';

const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

async function readBook(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const sheet = (name: string) => {
    const ws = wb.getWorksheet(name);
    if (!ws) throw new Error(`Không có sheet ${name}`);
    const rows: unknown[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      rows[n] = (row.values as unknown[]).slice(1);
    });
    return rows;
  };
  return { names: wb.worksheets.map((w) => w.name), sheet };
}

/** Các dòng dữ liệu nằm sau dòng tiêu đề cột (cột đầu = firstHeader). */
function dataRows(rows: unknown[][], firstHeader: string) {
  const h = rows.findIndex((r) => r && r[0] === firstHeader && r.length > 3);
  return { header: rows[h], data: rows.slice(h + 1).filter((r) => r && r.length > 3) };
}

describe('Reports: công nợ học phí Excel (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let adminToken: string;
  let teacherToken: string;
  let studentToken: string;
  let branchAId: string;
  let class7CId: string;
  const today = vnDateKey(new Date());
  const past = addDaysToDateKey(today, -10);
  const future = addDaysToDateKey(today, 10);

  const server = () => app.getHttpServer();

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

    const userModel = app.get<mongoose.Model<UserDocument>>(getModelToken(User.name));
    const classModel = app.get<mongoose.Model<ClassDocument>>(getModelToken(ClassEntity.name));
    const branchModel = app.get<mongoose.Model<BranchDocument>>(getModelToken(Branch.name));
    const cprModel = app.get<mongoose.Model<ClassPaymentRequestDocument>>(
      getModelToken(ClassPaymentRequest.name),
    );
    const sprModel = app.get<mongoose.Model<StudentPaymentRequestDocument>>(
      getModelToken(StudentPaymentRequest.name),
    );

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const [branchA, branchB] = await branchModel.create([
      { name: 'Cơ sở A' },
      { name: 'Cơ sở B' },
    ]);
    branchAId = branchA._id.toString();
    let phoneSeq = 0;
    const mk = (name: string, email: string, role: UserRole, extra = {}) => ({
      name,
      email,
      passwordHash,
      role,
      status: UserStatus.Active,
      branchId: branchA._id,
      phone: `09000000${String(++phoneSeq).padStart(2, '0')}`,
      ...extra,
    });
    const [admin, teacher, s1, s2, s3] = await userModel.create([
      mk('Admin CN', 'admin@cn.test', UserRole.Admin),
      mk('GV CN', 'teacher@cn.test', UserRole.Teacher),
      mk('Bùi An', 'a@cn.test', UserRole.Student, { studentCode: 'HS001' }),
      mk('Trần Bình', 'b@cn.test', UserRole.Student, { studentCode: 'HS002' }),
      mk('Lê Chi', 'c@cn.test', UserRole.Student, { studentCode: 'HS003', branchId: branchB._id }),
    ]);

    const [c9A, c7C] = await classModel.create([
      { name: 'Toán 9A', subject: 'Toán', branchId: branchA._id, teacherId: teacher._id },
      { name: 'Anh 7C', subject: 'Anh', branchId: branchB._id, teacherId: teacher._id },
    ]);
    // Dữ liệu cũ lưu branchId dạng chuỗi (ghi thẳng, bỏ qua ép kiểu) vẫn phải lọc được theo cơ sở.
    const legacy = await classModel.collection.insertOne({
      name: 'Lý 8B',
      subject: 'Lý',
      branchId: branchAId,
      teacherId: teacher._id,
      studentIds: [],
    });
    const c8B = { _id: legacy.insertedId, name: 'Lý 8B' };
    class7CId = c7C._id.toString();

    type ClassLite = { _id: unknown; name: string };
    const cpr = (cls: ClassLite, title: string, status = ClassPaymentRequestStatus.ACTIVE) => ({
      classId: cls._id,
      title,
      amount: 1_000_000,
      createdBy: admin._id,
      className: cls.name,
      status,
    });
    const [r9A, r8B, r7C, r9Acancel] = await cprModel.create([
      cpr(c9A, 'Học phí tháng'),
      cpr(c8B, 'Học phí tháng'),
      cpr(c7C, 'Học phí tháng'),
      cpr(c9A, 'Phí tài liệu', ClassPaymentRequestStatus.CANCELLED),
    ]);

    const spr = (
      parent: typeof r9A,
      cls: ClassLite,
      st: typeof s1,
      amount: number,
      status: StudentPaymentRequestStatus,
      dueKey: string,
      extra = {},
    ) => ({
      classPaymentRequestId: parent._id,
      classId: cls._id,
      studentId: st._id,
      studentName: st.name,
      studentCode: st.studentCode,
      className: cls.name,
      title: parent.title,
      dueDate: vnDateTime(dueKey, '23:59'),
      baseAmount: amount,
      finalAmount: amount,
      status,
      ...extra,
    });
    await sprModel.create([
      spr(r9A, c9A, s1, 1_000_000, StudentPaymentRequestStatus.PAID, past, {
        paidAt: vnDateTime(past, '09:00'),
      }),
      spr(r9A, c9A, s2, 1_000_000, StudentPaymentRequestStatus.PENDING, past),
      // Khoản đã huỷ và khoản thuộc yêu cầu lớp đã huỷ: không tính.
      spr(r9A, c9A, s2, 700_000, StudentPaymentRequestStatus.CANCELLED, past),
      spr(r9Acancel, c9A, s1, 500_000, StudentPaymentRequestStatus.PENDING, past),
      spr(r8B, c8B, s1, 2_000_000, StudentPaymentRequestStatus.PENDING, future, {
        baseAmount: 2_500_000,
        scholarshipPercent: 20,
      }),
      spr(r7C, c7C, s3, 1_500_000, StudentPaymentRequestStatus.OVERDUE, past),
    ]);

    const login = async (email: string) =>
      (await request(server()).post('/auth/login').send({ email, password: 'Test123!' }))
        .body.accessToken as string;
    adminToken = await login('admin@cn.test');
    teacherToken = await login('teacher@cn.test');
    studentToken = await login('a@cn.test');
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  const get = (token: string, qs = '') =>
    request(server())
      .get(`/reports/tuition-debt.xlsx?${qs}`)
      .set('Authorization', `Bearer ${token}`);

  const download = async (qs = '') => {
    const res = await get(adminToken, qs).buffer(true).parse(binary).expect(200);
    return { res, book: await readBook(res.body as Buffer) };
  };

  it('tính số ngày quá hạn theo ngày VN', () => {
    expect(daysOverdue(vnDateTime('2026-12-13', '23:59'), '2026-12-23')).toBe(10);
    expect(daysOverdue(vnDateTime('2026-12-23', '00:01'), '2026-12-23')).toBe(0);
  });

  it('admin xuất tất cả: tên file, 2 sheet, tổng hợp theo lớp/cơ sở', async () => {
    const { res, book } = await download();
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain(
      `cong-no-hoc-phi_tat-ca-co-so_${today}.xlsx`,
    );
    expect(book.names).toEqual(['Tổng hợp', 'Chi tiết']);

    const rows = book.sheet('Tổng hợp');
    expect(String(rows[1][0])).toBe('BÁO CÁO CÔNG NỢ HỌC PHÍ');
    expect(String(rows[2][0])).toContain('Cơ sở: Tất cả');
    expect(String(rows[2][0])).toContain('Trạng thái: Tất cả');

    const texts = rows.flat().filter((v): v is string => typeof v === 'string');
    expect(texts.some((t) => t.startsWith('Tỉ lệ thu chung: 18,2%'))).toBe(true);
    expect(texts.some((t) => t.includes('Tổng nợ quá hạn: 2.500.000đ (2 học sinh)'))).toBe(true);
    // Không lọc trạng thái thì không có dòng chú thích bộ lọc.
    expect(texts.some((t) => t.startsWith('Số liệu chỉ tính trên'))).toBe(false);
    expect(
      texts.find((t) => t.startsWith('5 lớp nợ nhiều nhất')),
    ).toBe('5 lớp nợ nhiều nhất: Lý 8B (2.000.000đ), Anh 7C (1.500.000đ), Toán 9A (1.000.000đ)');

    const { header, data } = dataRows(rows, 'Cơ sở');
    expect(header).toEqual([
      'Cơ sở',
      'Lớp',
      'Môn',
      'Số HS có khoản phí',
      'Phải thu',
      'Đã thu',
      'Còn nợ',
      'Trong đó quá hạn',
      'Số HS quá hạn',
      'Tỉ lệ thu (%)',
    ]);
    expect(data).toEqual([
      ['Cơ sở A', 'Lý 8B', 'Lý', 1, 2_000_000, 0, 2_000_000, 0, 0, 0],
      ['Cơ sở A', 'Toán 9A', 'Toán', 2, 2_000_000, 1_000_000, 1_000_000, 1_000_000, 1, 50],
      ['Cộng Cơ sở A', '', '', 2, 4_000_000, 1_000_000, 3_000_000, 1_000_000, 1, 25],
      ['Cơ sở B', 'Anh 7C', 'Anh', 1, 1_500_000, 0, 1_500_000, 1_500_000, 1, 0],
      ['Cộng Cơ sở B', '', '', 1, 1_500_000, 0, 1_500_000, 1_500_000, 1, 0],
      ['TỔNG CỘNG', '', '', 3, 5_500_000, 1_000_000, 4_500_000, 2_500_000, 2, 18.2],
    ]);
  });

  it('sheet Chi tiết: từng khoản, trạng thái tính lại, không có email/SĐT', async () => {
    const { book } = await download();
    const rows = book.sheet('Chi tiết');
    const { header, data } = dataRows(rows, 'Cơ sở');
    expect(header).toEqual([
      'Cơ sở',
      'Lớp',
      'Mã HS',
      'Họ tên',
      'Khoản phí',
      'Hạn nộp',
      'Học phí gốc',
      'Học bổng (%)',
      'Giảm trừ',
      'Phải đóng',
      'Trạng thái',
      'Ngày đóng',
      'Số ngày quá hạn',
      'Điều chỉnh',
    ]);
    const [y, m, d] = past.split('-');
    const pastLabel = `${d}/${m}/${y}`;
    expect(data.map((r) => [r[1], r[3], r[10], r[12] ?? null])).toEqual([
      ['Lý 8B', 'Bùi An', 'Chưa đóng', null],
      ['Toán 9A', 'Bùi An', 'Đã đóng', null],
      ['Toán 9A', 'Trần Bình', 'Quá hạn', 10],
      ['Anh 7C', 'Lê Chi', 'Quá hạn', 10],
    ]);
    expect(data[0].slice(6, 10)).toEqual([2_500_000, 20, 0, 2_000_000]);
    expect(data[1][11]).toBe(pastLabel);
    expect(data[2][5]).toBe(pastLabel);

    const all = [...rows, ...book.sheet('Tổng hợp')]
      .flat()
      .filter((v): v is string => typeof v === 'string');
    expect(all.some((t) => t.includes('@cn.test') || t.includes('09000000'))).toBe(false);
  });

  it('lọc cơ sở + quá hạn: chỉ khoản quá hạn của cơ sở đó, tên file theo cơ sở', async () => {
    const { res, book } = await download(`branchId=${branchAId}&status=overdue`);
    expect(res.headers['content-disposition']).toContain(`cong-no-hoc-phi_co-so-a_${today}.xlsx`);
    const detail = dataRows(book.sheet('Chi tiết'), 'Cơ sở').data;
    expect(detail.map((r) => [r[1], r[3]])).toEqual([['Toán 9A', 'Trần Bình']]);
    const summary = book.sheet('Tổng hợp');
    expect(String(summary[2][0])).toContain('Cơ sở: Cơ sở A');
    expect(String(summary[2][0])).toContain('Trạng thái: Quá hạn');
    const summaryTexts = summary.flat().filter((v): v is string => typeof v === 'string');
    expect(summaryTexts).toContain('Số liệu chỉ tính trên các khoản thuộc bộ lọc: Quá hạn');
    // 1 cơ sở thì không có dòng "Cộng ..."
    const data = dataRows(summary, 'Cơ sở').data;
    expect(data.map((r) => r[0])).toEqual(['Cơ sở A', 'TỔNG CỘNG']);
  });

  it('lọc trạng thái đã đóng / còn nợ và khoảng hạn nộp', async () => {
    const paid = await download('status=paid');
    expect(dataRows(paid.book.sheet('Chi tiết'), 'Cơ sở').data).toHaveLength(1);

    const unpaid = await download('status=unpaid');
    expect(dataRows(unpaid.book.sheet('Chi tiết'), 'Cơ sở').data).toHaveLength(3);

    const upcoming = await download(`dueFrom=${today}`);
    expect(
      dataRows(upcoming.book.sheet('Chi tiết'), 'Cơ sở').data.map((r) => r[1]),
    ).toEqual(['Lý 8B']);

    const exactDay = await download(`dueFrom=${past}&dueTo=${past}&classId=${class7CId}`);
    expect(
      dataRows(exactDay.book.sheet('Chi tiết'), 'Cơ sở').data.map((r) => r[3]),
    ).toEqual(['Lê Chi']);
  });

  it('khoản thu của lớp đã huỷ: vẫn thấy em đã đóng tiền, không thấy em chưa đóng, được miễn hay 0đ', async () => {
    const model = (name: string) => app.get<mongoose.Model<unknown>>(getModelToken(name));
    const newId = () => new mongoose.Types.ObjectId();
    const [classId, cancelled, active] = [newId(), newId(), newId()];
    await model(ClassEntity.name).create({
      _id: classId,
      name: 'Hoá 9',
      subject: 'Hoá',
      branchId: branchAId,
      teacherId: newId(),
    });
    const parent = (_id: typeof classId, title: string, status: ClassPaymentRequestStatus) => ({
      _id,
      classId,
      title,
      amount: 1_000_000,
      createdBy: newId(),
      className: 'Hoá 9',
      status,
    });
    await model(ClassPaymentRequest.name).create([
      parent(cancelled, 'Kỳ đã huỷ', ClassPaymentRequestStatus.CANCELLED),
      parent(active, 'Kỳ đang thu', ClassPaymentRequestStatus.ACTIVE),
    ]);
    const S = StudentPaymentRequestStatus;
    const row = (
      parentId: typeof classId,
      studentName: string,
      status: StudentPaymentRequestStatus,
      finalAmount = 1_000_000,
    ) => ({
      classPaymentRequestId: parentId,
      classId,
      studentId: newId(),
      studentName,
      className: 'Hoá 9',
      title: 'Học phí',
      dueDate: vnDateTime(past, '23:59'),
      baseAmount: 1_000_000,
      finalAmount,
      status,
    });
    await model(StudentPaymentRequest.name).create([
      row(cancelled, 'Đã đóng rồi huỷ', S.PAID),
      row(cancelled, 'Huỷ, 0đ', S.PAID, 0),
      row(cancelled, 'Huỷ, được miễn', S.WAIVED),
      row(cancelled, 'Huỷ, chưa đóng', S.CANCELLED),
      row(cancelled, 'Huỷ, sót dòng nợ', S.OVERDUE),
      row(active, 'Đang thu, đã đóng', S.PAID),
      row(active, 'Đang thu, còn nợ', S.PENDING),
    ]);

    const read = async (status: string) => {
      const { book } = await download(`classId=${classId.toString()}&status=${status}`);
      const summary = book.sheet('Tổng hợp');
      return {
        filters: String(summary[2][0]),
        total: dataRows(summary, 'Cơ sở').data[0]?.slice(3),
        detail: dataRows(book.sheet('Chi tiết'), 'Cơ sở').data.map((r) => [r[3], r[9], r[10]]),
      };
    };
    const kept = ['Đã đóng rồi huỷ', 1_000_000, 'Đã đóng (khoản thu đã huỷ)'];
    const paid = ['Đang thu, đã đóng', 1_000_000, 'Đã đóng'];
    const owing = ['Đang thu, còn nợ', 1_000_000, 'Quá hạn'];

    const all = await read('all');
    expect(all.detail).toHaveLength(3);
    expect(all.detail).toEqual(expect.arrayContaining([kept, paid, owing]));
    expect(all.total).toEqual([3, 3_000_000, 2_000_000, 1_000_000, 1_000_000, 1, 66.7]);
    expect(all.filters).toContain('Khoản thu đã huỷ: chỉ tính phần đã đóng');

    const onlyPaid = await read('paid');
    expect(onlyPaid.detail).toHaveLength(2);
    expect(onlyPaid.detail).toEqual(expect.arrayContaining([kept, paid]));
    for (const status of ['unpaid', 'overdue']) {
      expect((await read(status)).detail).toEqual([owing]);
    }
  });

  it('không có dữ liệu vẫn xuất được, có ghi chú', async () => {
    const { book } = await download(`dueFrom=${addDaysToDateKey(today, 100)}`);
    const texts = book
      .sheet('Tổng hợp')
      .flat()
      .filter((v): v is string => typeof v === 'string');
    expect(texts).toContain('Không có khoản phí nào khớp bộ lọc.');
  });

  it('tham số sai bị 400 có mã lỗi; cơ sở/lớp không tồn tại hoặc lệch nhau bị 404', async () => {
    await get(adminToken, 'status=abc').expect(400);
    await get(adminToken, 'branchId=abc').expect(400);
    await get(adminToken, 'dueFrom=23/12/2026').expect(400);
    const bad = await get(adminToken, 'dueFrom=2026-02-30').expect(400);
    expect(bad.body.code).toBe('INVALID_DATE');
    const range = await get(adminToken, 'dueFrom=2026-12-20&dueTo=2026-12-01').expect(400);
    expect(range.body.code).toBe('INVALID_DATE_RANGE');

    const ghost = new mongoose.Types.ObjectId().toString();
    await get(adminToken, `branchId=${ghost}`).expect(404);
    await get(adminToken, `classId=${ghost}`).expect(404);
    await get(adminToken, `branchId=${branchAId}&classId=${class7CId}`).expect(404);
  });

  it('chỉ admin: giáo viên và học sinh bị 403, chưa đăng nhập bị 401', async () => {
    await get(teacherToken).expect(403);
    await get(studentToken).expect(403);
    await request(server()).get('/reports/tuition-debt.xlsx').expect(401);
  });
});
