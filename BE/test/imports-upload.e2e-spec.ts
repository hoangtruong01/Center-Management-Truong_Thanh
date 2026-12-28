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
import { Branch } from '../src/branches/schemas/branch.schema';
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
    await app
      .get<Model<Branch>>(getModelToken(Branch.name))
      .create({ _id: branchId, name: 'Cơ sở 1', address: 'Số 1' });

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
    const before = await users.countDocuments();
    for (const buf of [
      Buffer.from(csv, 'utf8'),
      Buffer.from(csv.replace(/,/g, ';'), 'utf8'),
      Buffer.concat([
        Buffer.from([0xef, 0xbb, 0xbf]),
        Buffer.from(csv, 'utf8'),
      ]),
    ]) {
      const res = await upload(buf, 'text/csv', 'ds.csv').expect(400);
      expect(res.body).toMatchObject({
        code: 'IMPORT_FILE_CSV_UNSUPPORTED',
        message:
          'Không nhận file CSV. Vui lòng mở file bằng Excel, lưu lại dạng .xlsx rồi tải lên.',
      });
    }
    expect(await users.countDocuments()).toBe(before);
  });

  it('File .xlsx thật qua được bước kiểm nội dung (kể cả máy gửi MIME xls)', async () => {
    for (const type of [XLSX_MIME, 'application/vnd.ms-excel']) {
      const res = await upload(await headerOnlyXlsx(), type).expect(400);
      // Chỉ có tiêu đề: tới được trình đọc và báo không có dữ liệu.
      expect(res.body.code).toBeUndefined();
      expect(res.body.message).toBe('File không có dữ liệu');
    }
  });

  describe('phần trăm học bổng', () => {
    type Cell = { value: ExcelJS.CellValue; numFmt?: string };

    /** Mỗi ô là một học sinh có học bổng trong file .xlsx thật; trả kết quả theo thứ tự dòng. */
    const importPercents = async (
      cells: Cell[],
      tag: string,
      scholarship = 'Có',
    ) => {
      const wb = new ExcelJS.Workbook();
      const sheet = wb.addWorksheet('DS');
      sheet.addRow([
        'Họ tên',
        'Email',
        'Học bổng',
        'Loại học bổng',
        'Phần trăm (%)',
      ]);
      cells.forEach(({ value, numFmt }, i) => {
        const row = sheet.addRow([
          `HS ${tag} ${i}`,
          `${tag}${i}@imports.test`,
          scholarship,
          'Con giáo viên',
        ]);
        row.getCell(5).value = value;
        if (numFmt) row.getCell(5).numFmt = numFmt;
      });
      const res = await upload(
        Buffer.from(await wb.xlsx.writeBuffer()),
        XLSX_MIME,
      ).expect(201);
      const saved = await users
        .find({ email: new RegExp(`^${tag}\\d+@`) })
        .lean();
      return {
        body: res.body,
        percents: cells.map(
          (_, i) =>
            saved.find((u) => u.email === `${tag}${i}@imports.test`)
              ?.scholarshipPercent,
        ),
        created: saved.length,
      };
    };

    it('ô định dạng % ra đúng số người dùng nhìn thấy', async () => {
      const cases: Array<[Cell, number]> = [
        [{ value: 0.5, numFmt: '0%' }, 50],
        [{ value: 0.55, numFmt: '0.00%' }, 55],
        [{ value: 0.07, numFmt: '0%' }, 7],
        [{ value: 0.01, numFmt: '0%' }, 1],
        [{ value: 1, numFmt: '0%' }, 100],
        [{ value: { formula: '1/4', result: 0.25 }, numFmt: '0%' }, 25],
        [{ value: { formula: '20+20', result: 40 } }, 40],
        // Dấu % chỉ là chữ thêm vào: ô lưu 50, Excel hiện 50%.
        [{ value: 50, numFmt: '0"%"' }, 50],
        [{ value: 50 }, 50],
        [{ value: '50' }, 50],
        [{ value: '50%' }, 50],
        [{ value: ' 50 % ' }, 50],
        [{ value: '1%' }, 1],
      ];
      const { body, percents } = await importPercents(
        cases.map(([cell]) => cell),
        'dung',
      );
      expect(body).toMatchObject({ successful: cases.length, failed: 0 });
      expect(percents).toEqual(cases.map(([, percent]) => percent));
    });

    it('số từ 0 đến 1 không có dấu % => báo lỗi đúng dòng, không tạo tài khoản; dòng khác vẫn nhập', async () => {
      const { body, percents, created } = await importPercents(
        [
          { value: 0.5 },
          { value: 1 },
          { value: 0 },
          { value: '0,5' },
          { value: '0.5' },
          { value: 0.5, numFmt: '0"%"' },
          { value: 30 },
        ],
        'mo',
      );
      expect(body).toMatchObject({ total: 7, successful: 1, failed: 6 });
      expect(created).toBe(1);
      expect(percents[6]).toBe(30);
      body.results.slice(0, 6).forEach((r: any, i: number) => {
        expect(r).toMatchObject({ success: false, row: i + 2 });
        expect(r.error).toMatch(
          new RegExp(`^Dòng ${i + 2}: Phần trăm học bổng ".+" không rõ`),
        );
        expect(r.tempPassword).toBeUndefined();
      });
    });

    it('phần trăm lẻ, quá 100, âm hoặc là chữ => báo lỗi dòng, không lặng lẽ bỏ qua', async () => {
      const { body, created } = await importPercents(
        [
          { value: 0.125, numFmt: '0%' },
          { value: 1.5, numFmt: '0%' },
          { value: 150 },
          // ExcelJS đọc thành 0% nên ra 5000%: báo lỗi chứ không lấy sai.
          { value: 50, numFmt: '0\\%' },
          { value: -20 },
          { value: 'năm mươi' },
        ],
        'sai',
      );
      expect(body).toMatchObject({ successful: 0, failed: 6 });
      expect(created).toBe(0);
      for (const r of body.results) {
        expect(r.error).toMatch(/Phần trăm học bổng .*ví dụ 50%\.$/);
      }
    });

    it('để trống phần trăm hoặc không có học bổng => vẫn nhập như trước', async () => {
      const blank = await importPercents([{ value: null }], 'trong');
      expect(blank.body).toMatchObject({ successful: 1, failed: 0 });
      expect(blank.percents).toEqual([undefined]);
      const none = await importPercents([{ value: 0.5 }], 'khong', 'Không');
      expect(none.body).toMatchObject({ successful: 1, failed: 0 });
      expect(none.percents).toEqual([undefined]);
    });

    it('file mẫu tải về nhập lại được nguyên vẹn mức học bổng', async () => {
      const res = await request(app.getHttpServer())
        .get('/imports/template?role=student')
        .set('Authorization', `Bearer ${adminToken}`)
        .buffer(true)
        .parse((r, cb) => {
          const parts: Buffer[] = [];
          r.on('data', (c: Buffer) => parts.push(c));
          r.on('end', () => cb(null, Buffer.concat(parts)));
        })
        .expect(200);
      const done = await upload(res.body as Buffer, XLSX_MIME).expect(201);
      expect(done.body.successful).toBe(3);
      const saved = await users
        .find({ email: { $in: ['nguyenvana@email.com', 'levanc@email.com'] } })
        .sort({ email: -1 })
        .lean();
      expect(saved.map((u) => u.scholarshipPercent)).toEqual([50, 100]);
    });
  });

  it('MIME ngoài danh sách => 400 IMPORT_FILE_TYPE_UNSUPPORTED; không có file => IMPORT_FILE_REQUIRED', async () => {
    const res = await upload(
      Buffer.from('<html>'),
      'text/html',
      'a.html',
    ).expect(400);
    expect(res.body.code).toBe('IMPORT_FILE_TYPE_UNSUPPORTED');
    // Câu báo không còn mời gửi loại file mà hệ thống không đọc được.
    expect(res.body.message).toMatch(/^Chỉ nhận file Excel \.xlsx\./);
    expect(res.body.message).not.toMatch(/csv/i);
    const none = await request(app.getHttpServer())
      .post('/imports/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('role', 'student')
      .field('branchId', branchId)
      .expect(400);
    expect(none.body.code).toBe('IMPORT_FILE_REQUIRED');
  });
});
