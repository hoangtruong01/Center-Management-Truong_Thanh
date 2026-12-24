/**
 * childEmail: GHI luôn dạng chuẩn (trim + chữ thường); ĐỌC so không phân biệt hoa thường
 * để dữ liệu cũ (lưu nguyên chuỗi) vẫn khớp. Phụ huynh của HS không ghép theo SĐT.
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
import { ClassEntity } from '../src/classes/schemas/class.schema';
import { UsersService } from '../src/users/users.service';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

const PASSWORD = 'Test123!';

describe('childEmail chuẩn hoá khi ghi, so không phân biệt hoa thường khi đọc (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  let classes: Model<unknown>;
  let usersService: UsersService;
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
    classes = app.get(getModelToken(ClassEntity.name));
    usersService = app.get(UsersService);

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const make = async (key: string, extra: Partial<User>) => {
      const u = await users.create({
        name: key,
        email: `${key}@ce.test`,
        passwordHash,
        status: UserStatus.Active,
        ...extra,
      });
      ids[key] = u._id.toString();
    };
    await make('admin', { role: UserRole.Admin });
    await make('teacher', { role: UserRole.Teacher });
    await make('student', {
      role: UserRole.Student,
      parentPhone: '0933333333',
    });
    // Dữ liệu cũ: childEmail lưu nguyên chuỗi (hoa + khoảng trắng), ghi thẳng DB.
    await make('legacyparent', {
      role: UserRole.Parent,
      childEmail: '  STUDENT@CE.Test ',
    });
    // PH chỉ trùng SĐT phụ huynh của HS: không phải PH của em.
    await make('phoneparent', { role: UserRole.Parent, phone: '0933333333' });
    // PH chỉ liên kết qua childrenIds.
    await make('idsparent', { role: UserRole.Parent });
    await users.updateOne(
      { _id: ids.idsparent },
      { $set: { childrenIds: [ids.student] } },
    );

    await classes.create({
      name: 'Lớp CE',
      teacherId: new Types.ObjectId(ids.teacher),
      studentIds: [new Types.ObjectId(ids.student)],
    });

    for (const who of [
      'admin',
      'teacher',
      'legacyparent',
      'phoneparent',
      'idsparent',
      'student',
    ]) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${who}@ce.test`, password: PASSWORD });
      tokens[who] = res.body.accessToken;
      expect(tokens[who]).toBeTruthy();
    }
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('POST /users và PATCH /users/:id lưu childEmail dạng chuẩn', async () => {
    const created = await http()
      .post('/users')
      .set(as('admin'))
      .send({
        name: 'PH mới',
        email: 'phmoi@ce.test',
        role: UserRole.Parent,
        childEmail: '  Student@CE.TEST ',
      })
      .expect(201);
    expect((await users.findById(created.body._id).lean())?.childEmail).toBe(
      'student@ce.test',
    );

    await http()
      .patch(`/users/${created.body._id}`)
      .set(as('admin'))
      .send({ childEmail: ' KHAC@CE.Test' })
      .expect(200);
    expect((await users.findById(created.body._id).lean())?.childEmail).toBe(
      'khac@ce.test',
    );
  });

  it('findParentsForStudent: khớp childEmail cũ (hoa/khoảng trắng); KHÔNG ghép theo SĐT', async () => {
    const parents = await usersService.findParentsForStudent({
      studentId: ids.student,
      email: 'student@ce.test',
    });
    const found = parents.map((p) => p.name);
    expect(found).toContain('legacyparent');
    expect(found).not.toContain('phoneparent');
  });

  it('findByEmails: khớp childEmail cũ', async () => {
    const parents = await usersService.findByEmails(['student@ce.test']);
    expect(parents.map((p) => p.name)).toContain('legacyparent');
  });

  it('Danh bạ chat của GV: có PH với childEmail cũ của HS lớp mình', async () => {
    const res = await http()
      .get('/chat/available-users')
      .set(as('teacher'))
      .expect(200);
    const list = (
      Array.isArray(res.body) ? res.body : (res.body.users ?? [])
    ) as Array<{
      _id: string;
    }>;
    const listed = list.map((u) => String(u._id));
    expect(listed).toContain(ids.legacyparent);
    expect(listed).not.toContain(ids.phoneparent);
  });

  it('Học phí của con (GET /tuition/my-children): theo childEmail cũ và childrenIds; không theo SĐT', async () => {
    await http()
      .post('/tuition')
      .set(as('admin'))
      .send({ studentId: ids.student, amount: 500000 })
      .expect(201);
    for (const who of ['legacyparent', 'idsparent']) {
      const res = await http()
        .get('/tuition/my-children')
        .set(as(who))
        .expect(200);
      expect({ who, n: res.body.length }).toEqual({ who, n: 1 });
    }
    // HS xem học phí của mình (trước đây 500 vì populate classId không có trong schema).
    const mine = await http().get('/tuition/my').set(as('student')).expect(200);
    expect(mine.body).toHaveLength(1);

    const none = await http()
      .get('/tuition/my-children')
      .set(as('phoneparent'))
      .expect(200);
    expect(none.body).toEqual([]);
  });
});
