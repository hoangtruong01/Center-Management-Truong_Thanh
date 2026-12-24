/**
 * SEC-05: POST /imports/users chỉ nhận nội dung .xlsx thật (magic bytes ZIP).
 * File giả (HTML/CSV/xls/exe khai MIME Excel) bị chặn trước khi giải nén, không tạo user nào.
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

describe('POST /imports/users: kiểm nội dung file (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  let adminToken: string;
  const branchId = new Types.ObjectId().toString();

  const upload = (buf: Buffer, type: string, name = 'ds.xlsx') =>
    request(app.getHttpServer())
      .post('/imports/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('role', 'student')
      .field('branchId', branchId)
      .attach('file', buf, { filename: name, contentType: type });

  /** File .xlsx thật, chỉ có dòng tiêu đề (không tạo user nào). */
  const headerOnlyXlsx = async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('DS').addRow(['Họ tên', 'Email']);
    return Buffer.from(await wb.xlsx.writeBuffer());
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
      email: 'admin@imports.test',
      passwordHash: await bcrypt.hash('Test123!', 10),
      role: UserRole.Admin,
      status: UserStatus.Active,
    });
    adminToken = (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'admin@imports.test', password: 'Test123!' })
    ).body.accessToken;
    expect(adminToken).toBeTruthy();
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('File giả khai MIME Excel/CSV => 400 IMPORT_FILE_CONTENT_MISMATCH, không tạo user', async () => {
    const before = await users.countDocuments();
    const fakes: Array<[Buffer, string]> = [
      [Buffer.from('<html><script>alert(1)</script>'), XLSX_MIME],
      [Buffer.from('MZ\x90\x00 exe'), XLSX_MIME],
      // .xls đời cũ (OLE): trình đọc chỉ hiểu .xlsx
      [
        Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
        'application/vnd.ms-excel',
      ],
      [Buffer.alloc(0), XLSX_MIME],
      // CSV nhưng là nhị phân / không phải UTF-8
      [Buffer.from([0x4d, 0x5a, 0x00, 0x01]), 'text/csv'],
      [Buffer.from([0x41, 0xc3, 0x28, 0x0a]), 'application/csv'],
    ];
    for (const [buf, type] of fakes) {
      const res = await upload(buf, type).expect(400);
      expect({ type, code: res.body.code }).toEqual({
        type,
        code: 'IMPORT_FILE_CONTENT_MISMATCH',
      });
    }
    expect(await users.countDocuments()).toBe(before);
  });

  it('CSV văn bản UTF-8 (có/không BOM) => 400 IMPORT_FILE_CSV_UNSUPPORTED (trình đọc chỉ hiểu .xlsx)', async () => {
    const csv = 'Họ tên,Email\nAn,an@x.com\n';
    for (const buf of [
      Buffer.from(csv, 'utf8'),
      Buffer.concat([
        Buffer.from([0xef, 0xbb, 0xbf]),
        Buffer.from(csv, 'utf8'),
      ]),
    ]) {
      const res = await upload(buf, 'text/csv', 'ds.csv').expect(400);
      expect(res.body.code).toBe('IMPORT_FILE_CSV_UNSUPPORTED');
    }
  });

  it('File .xlsx thật qua được bước kiểm nội dung (kể cả máy gửi MIME xls)', async () => {
    for (const type of [XLSX_MIME, 'application/vnd.ms-excel']) {
      const res = await upload(await headerOnlyXlsx(), type).expect(400);
      // Chỉ có tiêu đề: tới được trình đọc và báo không có dữ liệu.
      expect(res.body.code).toBeUndefined();
      expect(res.body.message).toBe('File không có dữ liệu');
    }
  });

  it('MIME ngoài danh sách => 400 IMPORT_FILE_TYPE_UNSUPPORTED; không có file => IMPORT_FILE_REQUIRED', async () => {
    const res = await upload(
      Buffer.from('<html>'),
      'text/html',
      'a.html',
    ).expect(400);
    expect(res.body.code).toBe('IMPORT_FILE_TYPE_UNSUPPORTED');
    const none = await request(app.getHttpServer())
      .post('/imports/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('role', 'student')
      .field('branchId', branchId)
      .expect(400);
    expect(none.body.code).toBe('IMPORT_FILE_REQUIRED');
  });
});
