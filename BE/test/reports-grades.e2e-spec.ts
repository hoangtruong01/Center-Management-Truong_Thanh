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
  Grade,
  GradeCategory,
  GradeDocument,
  GradeType,
  GRADE_SHEET_INDEX_NAME,
} from '../src/grades/schemas/grade.schema';
import {
  GradingSheet,
  GradingSheetDocument,
} from '../src/grades/schemas/grading-sheet.schema';
import {
  Assignment,
  AssignmentDocument,
  AssignmentType,
} from '../src/assignments/schemas/assignment.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { vnDateKey, vnDateTime } from '../src/utils/vn-time';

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

function dataRows(rows: unknown[][], firstHeader: string) {
  const h = rows.findIndex((r) => r && r[0] === firstHeader);
  return {
    header: rows[h],
    data: rows.slice(h + 1).filter((r) => r && r.length > 2),
  };
}

const texts = (rows: unknown[][]) =>
  rows.flat().filter((v): v is string => typeof v === 'string');

describe('Reports: bảng điểm Excel (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let adminToken: string;
  let teacherToken: string;
  let otherTeacherToken: string;
  let studentToken: string;
  let classId: string;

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
    const gradeModel = app.get<mongoose.Model<GradeDocument>>(getModelToken(Grade.name));
    const sheetModel = app.get<mongoose.Model<GradingSheetDocument>>(
      getModelToken(GradingSheet.name),
    );
    const assignmentModel = app.get<mongoose.Model<AssignmentDocument>>(
      getModelToken(Assignment.name),
    );

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const branch = await branchModel.create({ name: 'Cơ sở Điểm' });
    const mk = (name: string, email: string, role: UserRole, extra = {}) => ({
      name,
      email,
      passwordHash,
      role,
      status: UserStatus.Active,
      branchId: branch._id,
      ...extra,
    });
    const [, teacher, , a, b, c] = await userModel.create([
      mk('Admin BD', 'admin@bd.test', UserRole.Admin),
      mk('GV Lớp', 'teacher@bd.test', UserRole.Teacher),
      mk('GV Khác', 'teacher2@bd.test', UserRole.Teacher),
      mk('Bùi An', 'a@bd.test', UserRole.Student, { studentCode: 'HS001' }),
      mk('Trần Bình', 'b@bd.test', UserRole.Student, { studentCode: 'HS002' }),
      // Đã rời lớp nhưng còn điểm trong lớp: vẫn có trong bảng điểm.
      mk('Lê Chi', 'c@bd.test', UserRole.Student, { studentCode: 'HS003' }),
    ]);

    const [cls, otherCls] = await classModel.create([
      {
        name: 'Toán 9A',
        subject: 'Toán',
        branchId: branch._id,
        teacherId: teacher._id,
        studentIds: [a._id, b._id],
      },
      { name: 'Văn 9B', branchId: branch._id, teacherId: teacher._id, studentIds: [a._id] },
    ]);
    classId = cls._id.toString();

    const [s15, s1t] = await sheetModel.create([
      {
        title: 'KT 15p tuần 1',
        classId: cls._id,
        category: GradeCategory.Test15Minutes,
        maxScore: 10,
        createdBy: teacher._id,
      },
      {
        title: 'KT 1 tiết chương 1',
        classId: cls._id,
        category: GradeCategory.Test30Minutes,
        maxScore: 10,
        createdBy: teacher._id,
      },
    ]);
    const hw = await assignmentModel.create({
      title: 'Bài tập về nhà 1',
      classId: cls._id,
      type: AssignmentType.Assignment,
      dueDate: vnDateTime('2026-11-06'),
      maxScore: 20,
      createdBy: teacher._id,
    });

    const g = (
      st: typeof a,
      score: number,
      maxScore: number,
      at: string,
      extra: Record<string, unknown> = {},
    ) => ({
      studentId: st._id,
      classId: cls._id,
      score,
      maxScore,
      type: GradeType.Manual,
      gradedBy: teacher._id,
      gradedAt: vnDateTime(at, '10:00'),
      ...extra,
    });
    const sheet15 = { gradingSheetId: s15._id, category: GradeCategory.Test15Minutes };
    const sheet1t = { gradingSheetId: s1t._id, category: GradeCategory.Test30Minutes };
    // Bên dưới có 2 điểm trùng (dữ liệu cũ, có trước unique index): chờ index tạo nền xong rồi gỡ.
    await gradeModel.init();
    await gradeModel.collection.dropIndex(GRADE_SHEET_INDEX_NAME);
    await gradeModel.create([
      g(a, 8, 10, '2026-11-02', sheet15),
      // Dữ liệu cũ có 2 điểm cùng bảng: lấy điểm mới nhất.
      g(a, 9, 10, '2026-11-03', { ...sheet15, feedback: 'Làm tốt' }),
      g(b, 6, 10, '2026-11-02', sheet15),
      g(a, 15, 20, '2026-11-05', {
        assignmentId: hw._id,
        type: GradeType.Assignment,
        feedback: 'Cần trình bày rõ',
      }),
      g(b, 20, 20, '2026-11-05', { assignmentId: hw._id, type: GradeType.Assignment }),
      g(a, 7, 10, '2026-11-10', sheet1t),
      g(b, 9, 10, '2026-11-10', { ...sheet1t, feedback: '   ' }),
      // Điểm nhập tay lẻ: 2 điểm giữa kỳ cùng ngày của 1 HS thành 2 cột.
      g(a, 9, 10, '2026-11-20', { category: GradeCategory.MidTerm }),
      {
        ...g(a, 8, 10, '2026-11-20', { category: GradeCategory.MidTerm }),
        gradedAt: vnDateTime('2026-11-20', '11:00'),
      },
      g(c, 5, 10, '2026-11-25', { category: GradeCategory.Other }),
      // Lớp khác: không được lẫn vào.
      { ...g(a, 1, 10, '2026-11-05', { category: GradeCategory.FinalTerm }), classId: otherCls._id },
    ]);

    const login = async (email: string) =>
      (await request(server()).post('/auth/login').send({ email, password: 'Test123!' }))
        .body.accessToken as string;
    adminToken = await login('admin@bd.test');
    teacherToken = await login('teacher@bd.test');
    otherTeacherToken = await login('teacher2@bd.test');
    studentToken = await login('a@bd.test');
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  const get = (token: string, qs: string) =>
    request(server())
      .get(`/reports/grades.xlsx?${qs}`)
      .set('Authorization', `Bearer ${token}`);

  const download = async (token: string, qs: string) => {
    const res = await get(token, qs).buffer(true).parse(binary).expect(200);
    return { res, book: await readBook(res.body as Buffer) };
  };

  it('admin xuất toàn bộ: tên file, cột theo bài, trung bình theo loại và chia đều', async () => {
    const { res, book } = await download(adminToken, `classId=${classId}`);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain(
      `bang-diem_toan-9a_${vnDateKey(new Date())}.xlsx`,
    );
    expect(book.names).toEqual(['Bảng điểm', 'Nhận xét']);

    const rows = book.sheet('Bảng điểm');
    expect(String(rows[1][0])).toBe('BẢNG ĐIỂM LỚP TOÁN 9A');
    expect(String(rows[2][0])).toContain('Lớp: Toán 9A (Toán)');
    expect(String(rows[2][0])).toContain('Ngày chấm: toàn bộ');
    expect(String(rows[2][0])).toContain('Số bài: 6');

    const { header, data } = dataRows(rows, 'STT');
    expect(header).toEqual([
      'STT',
      'Mã HS',
      'Họ tên',
      'KT 15p tuần 1 (/10)',
      'Bài tập về nhà 1 (/20)',
      'KT 1 tiết chương 1 (/10)',
      'Giữa kỳ 20/11 (/10)',
      'Giữa kỳ 20/11 (lần 2) (/10)',
      'Khác 25/11 (/10)',
      'TB 15 phút',
      'TB 1 tiết',
      'Giữa kỳ',
      'Cuối kỳ',
      'Điểm trung bình (chia đều)',
    ]);
    // Sắp theo tên: Bùi An, Lê Chi, Trần Bình.
    expect(data[0]).toEqual([
      1, 'HS001', 'Bùi An', 9, 15, 7, 9, 8, undefined, 9, 7, 8.5, undefined, 8.1,
    ]);
    expect(data[1]).toEqual([
      2, 'HS003', 'Lê Chi', undefined, undefined, undefined, undefined, undefined, 5,
      undefined, undefined, undefined, undefined, 5,
    ]);
    expect(data[2]).toEqual([
      3, 'HS002', 'Trần Bình', 6, 20, 9, undefined, undefined, undefined,
      6, 9, undefined, undefined, 8.33,
    ]);
    expect(data).toHaveLength(3);

    // Không có email trong file.
    expect(texts(rows).some((t) => t.includes('@bd.test'))).toBe(false);
  });

  it('sheet Nhận xét: chỉ dòng có nhận xét, kèm điểm/thang', async () => {
    const { book } = await download(adminToken, `classId=${classId}`);
    const { header, data } = dataRows(book.sheet('Nhận xét'), 'Mã HS');
    expect(header).toEqual(['Mã HS', 'Họ tên', 'Bài', 'Điểm', 'Nhận xét']);
    expect(data).toEqual([
      ['HS001', 'Bùi An', 'KT 15p tuần 1', '9/10', 'Làm tốt'],
      ['HS001', 'Bùi An', 'Bài tập về nhà 1', '15/20', 'Cần trình bày rõ'],
    ]);
  });

  it('lọc theo ngày chấm: chỉ bài trong khoảng, HS đã rời lớp không còn điểm thì không hiện', async () => {
    const { book } = await download(teacherToken, `classId=${classId}&from=2026-11-04&to=2026-11-10`);
    const rows = book.sheet('Bảng điểm');
    expect(String(rows[2][0])).toContain('Ngày chấm: từ 04/11/2026 đến 10/11/2026');
    const { header, data } = dataRows(rows, 'STT');
    expect(header.slice(3, 5)).toEqual(['Bài tập về nhà 1 (/20)', 'KT 1 tiết chương 1 (/10)']);
    expect(data.map((r) => r[2])).toEqual(['Bùi An', 'Trần Bình']);
  });

  it('chưa có điểm trong khoảng vẫn xuất được, có ghi chú', async () => {
    const { book } = await download(adminToken, `classId=${classId}&from=2027-01-01`);
    expect(texts(book.sheet('Bảng điểm'))).toContain(
      'Chưa có bài nào được chấm trong khoảng thời gian này.',
    );
    expect(texts(book.sheet('Nhận xét'))).toContain('Chưa có nhận xét nào.');
  });

  it('giáo viên không dạy lớp bị 404, học sinh bị 403, chưa đăng nhập bị 401', async () => {
    await get(otherTeacherToken, `classId=${classId}`).expect(404);
    await get(studentToken, `classId=${classId}`).expect(403);
    await request(server()).get(`/reports/grades.xlsx?classId=${classId}`).expect(401);
  });

  it('tham số sai bị 400 có mã lỗi; lớp không tồn tại bị 404', async () => {
    await get(adminToken, '').expect(400);
    await get(adminToken, 'classId=abc').expect(400);
    await get(adminToken, `classId=${classId}&from=04/11/2026`).expect(400);
    const bad = await get(adminToken, `classId=${classId}&to=2026-02-30`).expect(400);
    expect(bad.body.code).toBe('INVALID_DATE');
    const range = await get(adminToken, `classId=${classId}&from=2026-12-01&to=2026-11-01`).expect(400);
    expect(range.body.code).toBe('INVALID_DATE_RANGE');
    await get(adminToken, `classId=${new mongoose.Types.ObjectId().toString()}`).expect(404);
  });
});
