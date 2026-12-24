/**
 * Mã phụ huynh (parentCode, unique sparse) không còn gây 500 E11000:
 * - PH không có email con: không đặt mã (trước đây "" => PH thứ 2 lỗi).
 * - Bố/mẹ cùng 1 con: PH0001, PH0001-2...
 * - Áp dụng cả POST /users và import.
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

describe('Mã phụ huynh không trùng (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  let adminToken: string;

  const http = () => request(app.getHttpServer());
  const createUser = (body: Record<string, unknown>) =>
    http()
      .post('/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
  const codeOf = async (email: string) =>
    (await users.findOne({ email }).lean())?.parentCode;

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
    await users.syncIndexes();

    await users.create({
      name: 'Admin',
      email: 'admin@pcode.test',
      passwordHash: await bcrypt.hash('Test123!', 10),
      role: UserRole.Admin,
      status: UserStatus.Active,
    });
    adminToken = (
      await http()
        .post('/auth/login')
        .send({ email: 'admin@pcode.test', password: 'Test123!' })
    ).body.accessToken;
    expect(adminToken).toBeTruthy();
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('PH không có email con: nhiều người vẫn tạo được, không có parentCode', async () => {
    for (const email of ['ph-a@pcode.test', 'ph-b@pcode.test']) {
      await createUser({ name: email, email, role: UserRole.Parent }).expect(
        201,
      );
      const doc = await users.findOne({ email }).lean();
      expect(doc).toBeTruthy();
      expect('parentCode' in (doc as object)).toBe(false);
    }
  });

  it('Bố và mẹ cùng 1 con: PH<số HS> và PH<số HS>-2; mã cũ không đổi', async () => {
    await createUser({
      name: 'Con',
      email: 'con@pcode.test',
      role: UserRole.Student,
    }).expect(201);
    const studentCode = (
      await users.findOne({ email: 'con@pcode.test' }).lean()
    )?.studentCode as string;
    const base = studentCode.replace('HS', 'PH');

    for (const email of ['bo@pcode.test', 'me@pcode.test']) {
      await createUser({
        name: email,
        email,
        role: UserRole.Parent,
        childEmail: 'CON@pcode.test',
      }).expect(201);
    }
    expect(await codeOf('bo@pcode.test')).toBe(base);
    expect(await codeOf('me@pcode.test')).toBe(`${base}-2`);
  });

  it('PH có email con không khớp HS nào: mã tuần tự, không trùng', async () => {
    const codes = new Set<string>();
    for (const email of ['x1@pcode.test', 'x2@pcode.test']) {
      await createUser({
        name: email,
        email,
        role: UserRole.Parent,
        childEmail: 'khong-co@pcode.test',
      }).expect(201);
      const code = await codeOf(email);
      expect(code).toMatch(/^PH\d{4}(-\d+)?$/);
      codes.add(code as string);
    }
    expect(codes.size).toBe(2);
  });

  it('Import phụ huynh: 2 dòng cùng con + 1 dòng không có email con => cả 3 thành công', async () => {
    await createUser({
      name: 'Con 2',
      email: 'con2@pcode.test',
      role: UserRole.Student,
    }).expect(201);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('DS');
    ws.addRow(['Họ tên', 'Email', 'Email con']);
    ws.addRow(['Bố 2', 'bo2@pcode.test', 'con2@pcode.test']);
    ws.addRow(['Mẹ 2', 'me2@pcode.test', 'con2@pcode.test']);
    ws.addRow(['PH lẻ', 'le@pcode.test', '']);
    const xlsx = Buffer.from(await wb.xlsx.writeBuffer());

    const res = await http()
      .post('/imports/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('role', 'parent')
      .field('branchId', new Types.ObjectId().toString())
      .attach('file', xlsx, { filename: 'ph.xlsx', contentType: XLSX_MIME })
      .expect(201);
    expect(res.body.successful).toBe(3);
    expect(res.body.failed).toBe(0);

    // Cùng gốc PH<số của con 2>, khác nhau (gốc có thể đã bị mã tuần tự chiếm => hậu tố).
    const base = (
      await users.findOne({ email: 'con2@pcode.test' }).lean()
    )?.studentCode?.replace('HS', 'PH');
    const bo = await codeOf('bo2@pcode.test');
    const me = await codeOf('me2@pcode.test');
    for (const c of [bo, me]) expect(c?.split('-')[0]).toBe(base);
    expect(bo).not.toBe(me);
    expect(await codeOf('le@pcode.test')).toBeUndefined();
  });
});
