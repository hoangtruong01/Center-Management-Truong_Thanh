/**
 * SEC-03 3.7: import chỉ tạo được học sinh / giáo viên / phụ huynh;
 * branchId, classId phải là ObjectId hợp lệ. Sai thì 400 và không tạo user nào.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import * as ExcelJS from 'exceljs';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

describe('POST /imports/users: giới hạn role và id (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  let adminToken: string;
  let xlsx: Buffer;
  const branchId = new Types.ObjectId().toString();

  const upload = (fields: Record<string, string>) => {
    let req = request(app.getHttpServer())
      .post('/imports/users')
      .set('Authorization', `Bearer ${adminToken}`);
    for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
    return req.attach('file', xlsx, {
      filename: 'ds.xlsx',
      contentType: XLSX_MIME,
    });
  };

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
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    users = app.get(getModelToken(User.name));

    await users.create({
      name: 'Admin',
      email: 'admin@imports-dto.test',
      passwordHash: await bcrypt.hash('Test123!', 10),
      role: UserRole.Admin,
      status: UserStatus.Active,
    });
    adminToken = (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'admin@imports-dto.test', password: 'Test123!' })
    ).body.accessToken;
    expect(adminToken).toBeTruthy();

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('DS');
    ws.addRow(['Họ tên', 'Email']);
    ws.addRow(['Người Một', 'mot@imports-dto.test']);
    xlsx = Buffer.from(await wb.xlsx.writeBuffer());
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('role admin / role lạ => 400, không tạo user nào', async () => {
    const before = await users.countDocuments();
    for (const role of [UserRole.Admin, 'superadmin', '']) {
      const res = await upload({ role, branchId }).expect(400);
      expect(JSON.stringify(res.body.message)).toContain(
        'Vai trò chỉ được là học sinh, giáo viên hoặc phụ huynh',
      );
    }
    expect(await users.countDocuments()).toBe(before);
    expect(await users.countDocuments({ email: 'mot@imports-dto.test' })).toBe(
      0,
    );
  });

  it('branchId / classId không phải ObjectId => 400, không tạo user', async () => {
    const before = await users.countDocuments();
    const bad: Array<Record<string, string>> = [
      { role: 'student', branchId: 'abc' },
      { role: 'student', branchId: '{"$ne":null}' },
      { role: 'student', branchId, classId: 'lop-1' },
    ];
    for (const fields of bad) {
      await upload(fields).expect(400);
    }
    await upload({ role: 'student' }).expect(400); // thiếu branchId
    expect(await users.countDocuments()).toBe(before);
  });

  it('student/teacher/parent hợp lệ (classId rỗng coi như không gửi) => 201', async () => {
    const res = await upload({ role: 'teacher', branchId, classId: '' }).expect(
      201,
    );
    expect(res.body.successful).toBe(1);
    const created = await users
      .findOne({ email: 'mot@imports-dto.test' })
      .lean();
    expect(created?.role).toBe(UserRole.Teacher);
    expect(String(created?.branchId)).toBe(branchId);
  });

  it('GET /imports/template?role=admin => 400; role=student => file', async () => {
    await request(app.getHttpServer())
      .get('/imports/template?role=admin')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
    const ok = await request(app.getHttpServer())
      .get('/imports/template?role=student')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(ok.headers['content-type']).toContain('spreadsheetml');
  });
});
