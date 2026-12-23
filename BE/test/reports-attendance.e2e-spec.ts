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
import { Session, SessionDocument } from '../src/sessions/schemas/session.schema';
import {
  Attendance,
  AttendanceDocument,
  AttendanceSource,
} from '../src/attendance/schemas/attendance.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { SessionStatus } from '../src/sessions/dto/create-session.dto';
import { vnDateTime } from '../src/utils/vn-time';

/** Đọc body nhị phân của supertest thành Buffer. */
const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

async function readSheet(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.getWorksheet('Điểm danh');
  if (!ws) throw new Error('Không có sheet Điểm danh');
  const rows: unknown[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    rows[n] = (row.values as unknown[]).slice(1);
  });
  return rows;
}

describe('Reports: điểm danh Excel (e2e)', () => {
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
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    const userModel = app.get<mongoose.Model<UserDocument>>(getModelToken(User.name));
    const classModel = app.get<mongoose.Model<ClassDocument>>(getModelToken(ClassEntity.name));
    const branchModel = app.get<mongoose.Model<BranchDocument>>(getModelToken(Branch.name));
    const sessionModel = app.get<mongoose.Model<SessionDocument>>(getModelToken(Session.name));
    const attendanceModel = app.get<mongoose.Model<AttendanceDocument>>(
      getModelToken(Attendance.name),
    );

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const branch = await branchModel.create({ name: 'Cơ sở Báo cáo' });
    const mk = (name: string, email: string, role: UserRole, extra = {}) => ({
      name,
      email,
      passwordHash,
      role,
      status: UserStatus.Active,
      branchId: branch._id,
      ...extra,
    });
    const [, teacher, , studentA, studentB] = await userModel.create([
      mk('Admin RP', 'admin@rp.test', UserRole.Admin),
      mk('GV Lớp', 'teacher@rp.test', UserRole.Teacher),
      mk('GV Khác', 'teacher2@rp.test', UserRole.Teacher),
      mk('Bùi An', 'a@rp.test', UserRole.Student, { studentCode: 'HS001' }),
      mk('Trần Bình', 'b@rp.test', UserRole.Student, { studentCode: 'HS002' }),
    ]);

    const cls = await classModel.create({
      name: 'Toán 9A',
      subject: 'Toán',
      branchId: branch._id,
      teacherId: teacher._id,
      studentIds: [studentA._id, studentB._id],
    });
    classId = cls._id.toString();

    const mkSession = (date: string, time: string, status = SessionStatus.Approved) => ({
      classId: cls._id,
      teacherId: teacher._id,
      startTime: vnDateTime(date, time),
      endTime: new Date(vnDateTime(date, time).getTime() + 90 * 60_000),
      status,
    });
    const [s1, s2, s3] = await sessionModel.create([
      mkSession('2026-12-05', '08:00'),
      mkSession('2026-12-05', '14:00'), // cùng ngày => tiêu đề có giờ
      mkSession('2026-12-12', '08:00'),
      mkSession('2026-12-19', '08:00', SessionStatus.Cancelled), // không tính
      mkSession('2026-11-28', '08:00'), // tháng khác
    ]);

    await attendanceModel.create([
      { sessionId: s1._id, studentId: studentA._id, status: 'present' },
      { sessionId: s2._id, studentId: studentA._id, status: 'late' },
      { sessionId: s3._id, studentId: studentA._id, status: 'absent' },
      { sessionId: s1._id, studentId: studentB._id, status: 'excused' },
      {
        sessionId: s3._id,
        studentId: studentB._id,
        status: 'absent',
        source: AttendanceSource.Auto,
      },
    ]);

    const login = async (email: string) =>
      (await request(server()).post('/auth/login').send({ email, password: 'Test123!' }))
        .body.accessToken as string;
    adminToken = await login('admin@rp.test');
    teacherToken = await login('teacher@rp.test');
    otherTeacherToken = await login('teacher2@rp.test');
    studentToken = await login('a@rp.test');
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  const get = (token: string, qs: string) =>
    request(server())
      .get(`/reports/attendance.xlsx?${qs}`)
      .set('Authorization', `Bearer ${token}`);

  it('admin xuất được, đúng loại file, tên file và nội dung', async () => {
    const res = await get(adminToken, `classId=${classId}&month=2026-12`)
      .buffer(true)
      .parse(binary)
      .expect(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain(
      'diem-danh_toan-9a_2026-12.xlsx',
    );

    const rows = await readSheet(res.body as Buffer);
    expect(String(rows[1][0])).toContain('THÁNG 12/2026');
    expect(String(rows[2][0])).toContain('Lớp: Toán 9A');
    expect(String(rows[2][0])).toContain('Số buổi trong tháng: 3');

    const headerIdx = rows.findIndex((r) => r && r[0] === 'STT');
    expect(rows[headerIdx]).toEqual([
      'STT',
      'Mã HS',
      'Họ tên',
      '05/12 08:00',
      '05/12 14:00',
      '12/12',
      'Tổng buổi',
      'Có mặt',
      'Muộn',
      'Vắng có phép',
      'Vắng',
      'Tỉ lệ chuyên cần (%)',
    ]);
    // Sắp theo tên: Bùi An trước Trần Bình
    expect(rows[headerIdx + 1]).toEqual([1, 'HS001', 'Bùi An', 'C', 'M', 'V', 3, 1, 1, 0, 1, 66.7]);
    const rowB = rows[headerIdx + 2];
    expect(rowB.slice(0, 6)).toEqual([2, 'HS002', 'Trần Bình', 'P', undefined, 'V']);
    expect(rowB.slice(6)).toEqual([2, 0, 0, 1, 1, 0]);

    const notes = rows.flat().filter((v): v is string => typeof v === 'string');
    expect(notes.some((n) => n.includes('tự đánh vắng') && n.includes(': 1.'))).toBe(true);
    // Không có email/SĐT trong file
    expect(notes.some((n) => n.includes('@rp.test'))).toBe(false);
  });

  it('giáo viên dạy lớp xuất được', async () => {
    await get(teacherToken, `classId=${classId}&month=2026-12`).expect(200);
  });

  it('giáo viên không dạy lớp bị 404, học sinh bị 403', async () => {
    await get(otherTeacherToken, `classId=${classId}&month=2026-12`).expect(404);
    await get(studentToken, `classId=${classId}&month=2026-12`).expect(403);
  });

  it('tham số sai bị 400; lớp không tồn tại bị 404', async () => {
    await get(adminToken, `classId=${classId}&month=2026-13`).expect(400);
    await get(adminToken, 'classId=abc').expect(400);
    await get(adminToken, `classId=${new mongoose.Types.ObjectId().toString()}`).expect(404);
  });

  it('tháng không có buổi vẫn xuất được, có ghi chú', async () => {
    const res = await get(adminToken, `classId=${classId}&month=2026-10`)
      .buffer(true)
      .parse(binary)
      .expect(200);
    const rows = await readSheet(res.body as Buffer);
    const texts = rows.flat().filter((v): v is string => typeof v === 'string');
    expect(texts).toContain('Không có buổi học nào trong tháng này.');
  });

  it('chưa đăng nhập bị 401', async () => {
    await request(server()).get(`/reports/attendance.xlsx?classId=${classId}`).expect(401);
  });
});
