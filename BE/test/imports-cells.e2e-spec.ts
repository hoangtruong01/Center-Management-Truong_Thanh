/**
 * Nhập Excel: mọi cột và dòng tiêu đề đọc ô qua một chỗ (imports/import-cell.ts). Liên kết, chữ nhiều
 * định dạng, công thức ra đúng chữ người dùng nhìn thấy; ô lỗi thì báo dòng và cột.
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

describe('POST /imports/users: cách đọc ô Excel (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  let adminToken: string;
  const branchId = new Types.ObjectId().toString();

  /** Tạo file .xlsx thật rồi nhập. Phần tử null trong rows là một dòng trống. */
  const importFile = async (
    role: UserRole,
    headers: ExcelJS.CellValue[],
    rows: (ExcelJS.CellValue[] | null)[],
    status = 201,
  ): Promise<any> => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('DS');
    [headers, ...rows].forEach((values, r) =>
      values?.forEach((value, c) => {
        ws.getCell(r + 1, c + 1).value = value;
      }),
    );
    const res = await request(app.getHttpServer())
      .post('/imports/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('role', role)
      .field('branchId', branchId)
      .attach('file', Buffer.from(await wb.xlsx.writeBuffer()), {
        filename: 'ds.xlsx',
        contentType: XLSX_MIME,
      })
      .expect(status);
    expect(JSON.stringify(res.body)).not.toContain('[object Object]');
    return res.body;
  };

  const byEmail = (email: string) => users.findOne({ email }).lean();

  /** Excel tự biến email gõ tay thành liên kết. */
  const link = (email: string, text: unknown = email) =>
    ({ text, hyperlink: `mailto:${email}` }) as ExcelJS.CellValue;
  const rich = (...parts: string[]) => ({
    richText: parts.map((text, i) => ({ text, font: { bold: i % 2 === 1 } })),
  });
  const formula = (result?: string | number | Date | ExcelJS.CellErrorValue) =>
    ({ formula: 'Z1', result }) as ExcelJS.CellValue;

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
      email: 'admin@imports-cells.test',
      passwordHash: await bcrypt.hash('Test123!', 10),
      role: UserRole.Admin,
      status: UserStatus.Active,
    });
    adminToken = (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'admin@imports-cells.test', password: 'Test123!' })
    ).body.accessToken;
    expect(adminToken).toBeTruthy();
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('học sinh: liên kết, chữ nhiều định dạng, công thức đọc đúng ở mọi cột', async () => {
    const res = await importFile(
      UserRole.Student,
      [
        rich('Họ ', 'tên'),
        link('x@y.vn', 'Email'),
        formula('Số điện thoại'),
        'Giới tính',
        'Tên phụ huynh',
        'SĐT phụ huynh',
        'Học bổng',
        'Loại học bổng',
        'Phần trăm (%)',
      ],
      [
        [
          rich('Lê ', 'An'),
          link('hs1@imports-cells.test'),
          rich('0912', '000001'),
          formula('Nam'),
          rich('Lê ', 'Cha'),
          formula('0912000002'),
          rich('C', 'ó'),
          formula('Con giáo viên'),
          rich('4', '0%'),
        ],
        [
          'Bình',
          link('hs2@imports-cells.test', 'mailto:hs2@imports-cells.test'),
        ],
        [
          'Chi',
          link('hs3@imports-cells.test', rich('hs3@', 'imports-cells.test')),
        ],
        [formula('Dũng'), formula('hs4@imports-cells.test')],
      ],
    );
    expect(res).toMatchObject({ successful: 4, failed: 0 });
    expect(res.results.map((r: any) => r.email)).toEqual(
      [1, 2, 3, 4].map((n) => `hs${n}@imports-cells.test`),
    );
    expect(await byEmail('hs1@imports-cells.test')).toMatchObject({
      name: 'Lê An',
      phone: '0912000001',
      gender: 'male',
      parentName: 'Lê Cha',
      parentPhone: '0912000002',
      hasScholarship: true,
      scholarshipType: 'teacher_child',
      scholarshipPercent: 40,
    });
    expect((await byEmail('hs4@imports-cells.test'))?.name).toBe('Dũng');
  });

  it('giáo viên và phụ huynh: email và email con dạng liên kết', async () => {
    expect(
      await importFile(
        UserRole.Teacher,
        ['Họ tên', 'Email', 'Môn dạy'],
        [[rich('Cô ', 'Hoa'), link('gv1@imports-cells.test'), 'Toán']],
      ),
    ).toMatchObject({ successful: 1, failed: 0 });
    expect(await byEmail('gv1@imports-cells.test')).toMatchObject({
      name: 'Cô Hoa',
      role: UserRole.Teacher,
    });

    expect(
      await importFile(
        UserRole.Parent,
        ['Họ tên', 'Email', 'Email con'],
        [
          [
            'Lê Cha',
            link('ph1@imports-cells.test'),
            link('hs1@imports-cells.test'),
          ],
        ],
      ),
    ).toMatchObject({ successful: 1, failed: 0 });
    expect(await byEmail('ph1@imports-cells.test')).toMatchObject({
      role: UserRole.Parent,
      childEmail: 'hs1@imports-cells.test',
    });
  });

  it.each([UserRole.Student, UserRole.Teacher, UserRole.Parent])(
    '%s: ô lỗi, công thức chưa có kết quả => báo đúng dòng và tên cột, dòng khác vẫn nhập',
    async (role) => {
      const mail = (n: number) => `loi${n}-${role}@imports-cells.test`;
      const res = await importFile(
        role,
        ['Họ tên', 'Email', 'Số điện thoại'],
        [
          ['Một', { error: '#N/A' }],
          null, // dòng trống không làm lệch số dòng báo lỗi
          ['Hai', formula()],
          [formula({ error: '#REF!' }), link(mail(3)), { error: '#REF!' }],
          ['Bốn', link(mail(4))],
        ],
      );
      expect(res).toMatchObject({ total: 4, successful: 1, failed: 3 });
      expect(res.results.map((r: any) => [r.row, r.success])).toEqual([
        [2, false],
        [4, false],
        [5, false],
        [6, true],
      ]);
      const errors = res.results.map((r: any) => r.error);
      expect(errors[0]).toMatch(/^Dòng 2: Không đọc được cột "Email"\. /);
      expect(errors[1]).toMatch(/^Dòng 4: Không đọc được cột "Email"\. /);
      expect(errors[2]).toMatch(
        /^Dòng 5: Không đọc được cột "Họ tên", "Số điện thoại"\. /,
      );
      // Phần đọc được vẫn trả về để người dùng nhận ra dòng.
      expect(res.results[0].name).toBe('Một');
      expect(res.results[2].email).toBe(mail(3));
      expect(await byEmail(mail(3))).toBeNull();
      expect(await byEmail(mail(4))).not.toBeNull();
    },
  );

  it('ô tiêu đề bị lỗi => 400 nói rõ ô nào, không tạo tài khoản', async () => {
    const before = await users.countDocuments();
    const res = await importFile(
      UserRole.Student,
      ['Họ tên', { error: '#REF!' }],
      [['An', 'tieude@imports-cells.test']],
      400,
    );
    expect(res.message).toMatch(/^Dòng 1: tiêu đề ở ô B1 không đọc được\. /);
    expect(await users.countDocuments()).toBe(before);
  });

  it('ngày sinh: ô ngày, chữ năm-tháng-ngày, công thức ra cùng một ngày; để trống thì không có', async () => {
    const day = new Date('2010-01-15T00:00:00.000Z');
    const cells: ExcelJS.CellValue[] = [
      day,
      '2010-01-15',
      formula('2010-01-15'),
      rich('2010-', '01-15'),
      null,
    ];
    const res = await importFile(
      UserRole.Student,
      ['Họ tên', 'Email', 'Ngày sinh'],
      cells.map((cell, i) => ['HS', `ns${i}@imports-cells.test`, cell]),
    );
    expect(res).toMatchObject({ successful: 5, failed: 0 });
    const days: unknown[] = [];
    for (let i = 0; i < cells.length; i++) {
      days.push((await byEmail(`ns${i}@imports-cells.test`))?.dateOfBirth);
    }
    expect(days).toEqual([day, day, day, day, undefined]);
  });
});
