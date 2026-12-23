/**
 * SEC-04 (d): giáo viên gọi GET /users và GET /users/:id chỉ nhận trường tối thiểu
 * của người cùng chi nhánh. GV không có chi nhánh không thấy ai. Admin không đổi.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

const PASSWORD = 'Test123!';
const SENSITIVE = [
  'phone',
  'dateOfBirth',
  'parentPhone',
  'parentName',
  'hasScholarship',
  'scholarshipType',
  'scholarshipPercent',
  'passwordHash',
  'email',
];

describe('GET /users cho giáo viên: chỉ trường tối thiểu (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  const branchA = new Types.ObjectId().toString();
  const branchB = new Types.ObjectId().toString();
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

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

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const seed: Array<[string, Partial<User>]> = [
      ['admin', { role: UserRole.Admin }],
      [
        'teacherA',
        { role: UserRole.Teacher, branchId: branchA, phone: '0900000001' },
      ],
      ['teacherNoBranch', { role: UserRole.Teacher }],
      [
        'studentA',
        {
          role: UserRole.Student,
          branchId: branchA,
          studentCode: 'HS0001',
          phone: '0900000002',
          dateOfBirth: new Date('2012-01-01'),
          parentName: 'Mẹ HS',
          parentPhone: '0900000003',
          hasScholarship: true,
          scholarshipType: 'orphan' as User['scholarshipType'],
          scholarshipPercent: 50,
        },
      ],
      [
        'parentA',
        {
          role: UserRole.Parent,
          branchId: branchA,
          parentCode: 'PH0001',
          childEmail: 'studenta@view.test',
          phone: '0900000004',
        },
      ],
      [
        'studentB',
        { role: UserRole.Student, branchId: branchB, studentCode: 'HS0002' },
      ],
    ];
    for (const [key, extra] of seed) {
      const u = await users.create({
        name: key,
        email: `${key.toLowerCase()}@view.test`,
        passwordHash,
        status: UserStatus.Active,
        ...extra,
      });
      ids[key] = u._id.toString();
    }
    for (const who of ['admin', 'teacherA', 'teacherNoBranch']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${who.toLowerCase()}@view.test`, password: PASSWORD });
      tokens[who] = res.body.accessToken;
      expect(tokens[who]).toBeTruthy();
    }
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  const expectMinimal = (u: Record<string, unknown>) => {
    for (const f of SENSITIVE)
      expect({ f, v: u[f] }).toEqual({ f, v: undefined });
  };

  it('GV có chi nhánh: chỉ thấy người cùng chi nhánh, không có trường nhạy cảm', async () => {
    const res = await http().get('/users').set(as('teacherA')).expect(200);
    const names = res.body.map((u: { name: string }) => u.name).sort();
    expect(names).toEqual(['parentA', 'studentA', 'teacherA']);
    res.body.forEach(expectMinimal);

    const student = res.body.find(
      (u: { name: string }) => u.name === 'studentA',
    );
    expect(student).toEqual({
      _id: ids.studentA,
      name: 'studentA',
      role: UserRole.Student,
      branchId: branchA,
      studentCode: 'HS0001',
    });
  });

  it('GV lọc role=parent: có childEmail để ghép phụ huynh khi gửi thông báo điểm danh', async () => {
    const res = await http()
      .get('/users?role=parent')
      .set(as('teacherA'))
      .expect(200);
    expect(res.body).toEqual([
      {
        _id: ids.parentA,
        name: 'parentA',
        role: UserRole.Parent,
        branchId: branchA,
        parentCode: 'PH0001',
        childEmail: 'studenta@view.test',
      },
    ]);
  });

  it('GV truyền branchId chi nhánh khác: bị bỏ qua, vẫn chỉ chi nhánh mình', async () => {
    const res = await http()
      .get(`/users?branchId=${branchB}`)
      .set(as('teacherA'))
      .expect(200);
    expect(res.body.some((u: { name: string }) => u.name === 'studentB')).toBe(
      false,
    );
  });

  it('GV không có chi nhánh: GET /users => [] (trước đây thấy cả hệ thống)', async () => {
    const res = await http()
      .get('/users')
      .set(as('teacherNoBranch'))
      .expect(200);
    expect(res.body).toEqual([]);
    await http()
      .get(`/users/${ids.studentA}`)
      .set(as('teacherNoBranch'))
      .expect(404);
  });

  it('GV GET /users/:id: cùng chi nhánh => tối thiểu; khác chi nhánh / id sai / không tồn tại => 404', async () => {
    const same = await http()
      .get(`/users/${ids.studentA}`)
      .set(as('teacherA'))
      .expect(200);
    expectMinimal(same.body);
    expect(same.body.name).toBe('studentA');

    for (const id of [ids.studentB, 'abc', new Types.ObjectId().toString()]) {
      const res = await http()
        .get(`/users/${id}`)
        .set(as('teacherA'))
        .expect(404);
      expect(res.body.message).toBe('Không tìm thấy dữ liệu');
    }
  });

  it('GV xem chính mình và admin xem người khác: vẫn đầy đủ như cũ', async () => {
    const self = await http()
      .get(`/users/${ids.teacherA}`)
      .set(as('teacherA'))
      .expect(200);
    expect(self.body.email).toBe('teachera@view.test');
    expect(self.body.phone).toBe('0900000001');
    expect(self.body.passwordHash).toBeUndefined();

    const list = await http().get('/users').set(as('admin')).expect(200);
    const student = list.body.find(
      (u: { name: string }) => u.name === 'studentA',
    );
    expect(student.phone).toBe('0900000002');
    expect(student.scholarshipPercent).toBe(50);

    const one = await http()
      .get(`/users/${ids.studentA}`)
      .set(as('admin'))
      .expect(200);
    expect(one.body.parentPhone).toBe('0900000003');
  });
});
