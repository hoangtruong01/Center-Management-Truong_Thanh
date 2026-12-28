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
import { Branch } from '../src/branches/schemas/branch.schema';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { addDaysToDateKey, vnDateKey } from '../src/utils/vn-time';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

describe('POST /imports/users: cách đọc ô Excel (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  let adminToken: string;
  // Tên lưu dạng dấu rời (NFD), giống tên gõ trên máy Mac.
  const BRANCH = 'Cơ sở Quận 1';
  const branchId = new Types.ObjectId().toString();

  const send = async (
    role: UserRole,
    wb: ExcelJS.Workbook,
    status = 201,
    branch = branchId,
  ) =>
    request(app.getHttpServer())
      .post('/imports/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('role', role)
      .field('branchId', branch)
      .attach('file', Buffer.from(await wb.xlsx.writeBuffer()), {
        filename: 'ds.xlsx',
        contentType: XLSX_MIME,
      })
      .expect(status);

  /** Tải file mẫu như nút "Tải file mẫu" trên web. */
  const template = async (role: UserRole) => {
    const file = await request(app.getHttpServer())
      .get(`/imports/template?role=${role}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse((r, cb) => {
        const parts: Buffer[] = [];
        r.on('data', (c: Buffer) => parts.push(c));
        r.on('end', () => cb(null, Buffer.concat(parts)));
      })
      .expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.body);
    return wb;
  };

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
    const res = await send(role, wb, status);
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
    await app
      .get<Model<Branch>>(getModelToken(Branch.name))
      .create({
        _id: branchId,
        name: BRANCH.normalize('NFD'),
        address: 'Số 1',
      });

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

  it('ngày sinh dạng chữ hiểu là ngày/tháng/năm; ô ngày có giờ vẫn đúng ngày', async () => {
    const cases: [ExcelJS.CellValue, string][] = [
      ['05/01/2010', '2010-01-05'],
      ['15/01/2010', '2010-01-15'],
      ['5-1-2010', '2010-01-05'],
      ['05.01.2010', '2010-01-05'],
      [' 29/02/2012 ', '2012-02-29'],
      ['2010-1-5', '2010-01-05'],
      ['01/01/1900', '1900-01-01'],
      [new Date('2010-01-05T23:30:00.000Z'), '2010-01-05'],
      [new Date('2010-01-05T00:00:00.000Z'), '2010-01-05'],
    ];
    const res = await importFile(
      UserRole.Teacher,
      ['Họ tên', 'Email', 'Ngày sinh'],
      cases.map(([cell], i) => ['GV', `nd${i}@imports-cells.test`, cell]),
    );
    expect(res).toMatchObject({ successful: cases.length, failed: 0 });
    for (let i = 0; i < cases.length; i++) {
      const saved = (await byEmail(`nd${i}@imports-cells.test`))?.dateOfBirth;
      expect(saved?.toISOString()).toBe(`${cases[i][1]}T00:00:00.000Z`);
      expect(vnDateKey(saved!)).toBe(cases[i][1]);
    }
  });

  it('ngày sinh sai => báo lỗi dòng bằng tiếng Việt, không tạo tài khoản', async () => {
    const today = vnDateKey(new Date());
    const cases: [ExcelJS.CellValue, string][] = [
      ['31/02/2010', 'không có thật'],
      ['29/02/2010', 'không có thật'],
      ['01/13/2010', 'không có thật'],
      ['00/01/2010', 'không có thật'],
      ['15/01/10', 'không đọc được'],
      ['15/01-2010', 'không đọc được'],
      ['tháng 1', 'không đọc được'],
      [40193, 'không đọc được'],
      [2010, 'không đọc được'],
      ['31/12/1899', 'trước năm 1900'],
      [addDaysToDateKey(today, 1), 'ở tương lai'],
      [new Date(`${addDaysToDateKey(today, 2)}T00:00:00Z`), 'ở tương lai'],
      [today, ''],
    ];
    const res = await importFile(
      UserRole.Student,
      ['Họ tên', 'Email', 'Ngày sinh'],
      cases.map(([cell], i) => ['HS', `nx${i}@imports-cells.test`, cell]),
    );
    expect(res).toMatchObject({ successful: 1, failed: cases.length - 1 });
    cases.slice(0, -1).forEach(([, reason], i) => {
      expect(res.results[i].error).toMatch(
        new RegExp(`^Dòng ${i + 2}: Ngày sinh ".+" ${reason}\\. Ghi theo`),
      );
    });
    expect(await users.countDocuments({ email: /^nx\d+@imports-cells/ })).toBe(
      1,
    );
  });

  it('số điện thoại: ô số 9 chữ số đầu 3, 5, 7, 8, 9 thêm số 0; ô chữ và số khác giữ nguyên', async () => {
    const cases: [ExcelJS.CellValue, string][] = [
      [312345678, '0312345678'],
      [512345678, '0512345678'],
      [712345678, '0712345678'],
      [812345678, '0812345678'],
      [formula(912345678), '0912345678'],
      ['912345679', '912345679'],
      ['0912345680', '0912345680'],
      [212345678, '212345678'],
      [91234567, '91234567'],
      [84912345678, '84912345678'],
    ];
    const res = await importFile(
      UserRole.Student,
      ['Họ tên', 'Email', 'Số điện thoại', 'SĐT phụ huynh'],
      cases.map(([cell], i) => ['HS', `dt${i}@imports-cells.test`, cell, cell]),
    );
    expect(res).toMatchObject({ successful: cases.length, failed: 0 });
    for (let i = 0; i < cases.length; i++) {
      expect(await byEmail(`dt${i}@imports-cells.test`)).toMatchObject({
        phone: cases[i][1],
        parentPhone: cases[i][1],
      });
    }
  });

  it.each([UserRole.Student, UserRole.Teacher, UserRole.Parent])(
    '%s: cột Cơ sở khác cơ sở đang chọn => lỗi dòng nêu cả hai tên; trùng tên hoặc để trống thì nhập',
    async (role) => {
      const cells = [
        BRANCH.normalize('NFC'),
        BRANCH.normalize('NFD'),
        '  CƠ  SỞ quận 1 ',
        rich('Cơ sở ', 'Quận 1'),
        null,
        '   ',
        'Cơ sở Quận 2',
        'Cơ sở Quận 10',
      ];
      const res = await importFile(
        role,
        ['Họ tên', 'Email', 'Cơ sở'],
        cells.map((cell, i) => [
          'A',
          `cs${i}-${role}@imports-cells.test`,
          cell,
        ]),
      );
      expect(res).toMatchObject({ successful: 6, failed: 2 });
      ['Cơ sở Quận 2', 'Cơ sở Quận 10'].forEach((name, i) => {
        const { row, error } = res.results[6 + i];
        expect(row).toBe(8 + i);
        expect(error.normalize('NFC')).toBe(
          `Dòng ${8 + i}: Cơ sở trong file là "${name}" nhưng đang chọn nhập vào "${BRANCH}". Chọn lại cơ sở hoặc sửa cột Cơ sở.`.normalize(
            'NFC',
          ),
        );
      });
      const saved = await users
        .find({ email: new RegExp(`^cs\\d-${role}@`) })
        .lean();
      expect(saved).toHaveLength(6);
      for (const u of saved) expect(String(u.branchId)).toBe(branchId);
    },
  );

  it('cơ sở đang chọn không tồn tại mà file có cột Cơ sở => 404, không tạo tài khoản', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('DS').addRows([
      ['Họ tên', 'Email', 'Cơ sở'],
      ['A', 'khongco@imports-cells.test', BRANCH],
    ]);
    const res = await send(
      UserRole.Student,
      wb,
      404,
      new Types.ObjectId().toString(),
    );
    expect(res.body.message).toBe('Không tìm thấy cơ sở');
    expect(await byEmail('khongco@imports-cells.test')).toBeNull();
  });

  describe('file mẫu tải từ API: mọi cột vào đúng trường', () => {
    /** Tên cột => ô điền vào và trường phải có. Thêm cột vào file mẫu thì phải thêm ở đây. */
    type Filled = Record<string, [ExcelJS.CellValue, Record<string, unknown>]>;
    const common = (n: number): Filled => ({
      'Họ tên': [`Mẫu ${n}`, { name: `Mẫu ${n}` }],
      Email: [
        link(`mau${n}@imports-cells.test`),
        { email: `mau${n}@imports-cells.test` },
      ],
      'Số điện thoại': [980000000 + n, { phone: `098000000${n}` }],
    });
    const birth: Filled = {
      'Ngày sinh': [
        '05/01/2010',
        { dateOfBirth: new Date('2010-01-05T00:00:00.000Z') },
      ],
      'Giới tính': ['Nữ', { gender: 'female' }],
    };
    const templates: [UserRole, Filled][] = [
      [
        UserRole.Student,
        {
          ...common(1),
          ...birth,
          'Tên phụ huynh': ['Mẫu Mẹ', { parentName: 'Mẫu Mẹ' }],
          'SĐT phụ huynh': [370000001, { parentPhone: '0370000001' }],
          'Học bổng': ['Có', { hasScholarship: true }],
          'Loại học bổng': ['Con mồ côi', { scholarshipType: 'orphan' }],
          'Phần trăm (%)': ['70%', { scholarshipPercent: 70 }],
          // Chỉ để đối chiếu; cơ sở lưu lại được kiểm riêng bên dưới.
          'Cơ sở': [BRANCH, {}],
        },
      ],
      [
        UserRole.Teacher,
        {
          ...common(2),
          ...birth,
          'Môn dạy': [
            'toán; Tiếng Anh, english,Cờ vua',
            { subjects: ['Toán', 'Tiếng Anh', 'Cờ vua'] },
          ],
        },
      ],
      [
        UserRole.Parent,
        {
          ...common(3),
          'Email con (học sinh)': [
            link('mau1@imports-cells.test'),
            { childEmail: 'mau1@imports-cells.test' },
          ],
        },
      ],
    ];

    it.each(templates)('%s', async (role, filled) => {
      const wb = await template(role);
      const ws = wb.worksheets[0];
      const headers = (ws.getRow(1).values as string[]).slice(1);
      expect([...headers].sort()).toEqual(Object.keys(filled).sort());

      // Điền đè lên dòng mẫu đầu tiên, xoá các dòng mẫu còn lại như người dùng làm.
      for (let r = 3; r <= ws.rowCount; r++) ws.getRow(r).values = [];
      headers.forEach((h, i) => (ws.getCell(2, i + 1).value = filled[h][0]));
      const res = await send(role, wb);
      expect(res.body).toMatchObject({ total: 1, successful: 1, failed: 0 });

      const saved = await byEmail(res.body.results[0].email);
      expect(saved).toMatchObject(
        Object.assign({ role }, ...Object.values(filled).map(([, f]) => f)),
      );
      expect(String(saved?.branchId)).toBe(branchId);
    });

    it('dòng ví dụ trong file mẫu nhập được, không có dòng nào sai cách ghi', async () => {
      for (const [role, count] of [
        [UserRole.Student, 3],
        [UserRole.Teacher, 2],
        [UserRole.Parent, 2],
      ] as const) {
        const wb = await template(role);
        const res = await send(role, wb);
        // File mẫu học sinh có thêm dòng ghi chú, dòng đó không phải học sinh.
        const people = res.body.results.filter(
          (r: any) => !String(r.name).startsWith('[GHI CHÚ'),
        );
        expect(people.map((r: any) => r.error)).toEqual(
          Array(count).fill(undefined),
        );
      }
    });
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
