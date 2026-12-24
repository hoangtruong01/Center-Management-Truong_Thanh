/**
 * PATCH /users/me/profile: HS/PH/GV (và admin) chỉ tự sửa name, phone, avatarUrl.
 * Trường khác => 400. phone "" => xoá số (unset). SĐT trùng người khác => 409.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

const PASSWORD = 'Test123!';
const AVATAR =
  'https://res.cloudinary.com/demo/image/upload/v1700000000/avatar.jpg';

describe('PATCH /users/me/profile (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  const tokens: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const patchAs = (who: string, body: Record<string, unknown>) =>
    http()
      .patch('/users/me/profile')
      .set('Authorization', `Bearer ${tokens[who]}`)
      .send(body);
  const doc = (who: string) =>
    users.findOne({ email: `${who}@me.test` }).lean();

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

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const roles: Array<[string, UserRole, string]> = [
      ['student', UserRole.Student, '0910000001'],
      ['parent', UserRole.Parent, '0910000002'],
      ['teacher', UserRole.Teacher, '0910000003'],
      ['admin', UserRole.Admin, '0910000004'],
    ];
    for (const [key, role, phone] of roles) {
      await users.create({
        name: key,
        email: `${key}@me.test`,
        phone,
        passwordHash,
        role,
        status: UserStatus.Active,
        teacherNote:
          role === UserRole.Teacher ? 'ghi chú trung tâm' : undefined,
      });
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@me.test`, password: PASSWORD });
      tokens[key] = res.body.accessToken;
      expect(tokens[key]).toBeTruthy();
    }
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('HS / PH / GV tự sửa được name (trim), phone, avatarUrl', async () => {
    for (const [i, who] of ['student', 'parent', 'teacher'].entries()) {
      const res = await patchAs(who, {
        name: `  ${who} mới  `,
        phone: '+84 912-345.67' + i,
        avatarUrl: AVATAR,
      }).expect(200);
      expect(res.body.name).toBe(`${who} mới`);
      expect(res.body.avatarUrl).toBe(AVATAR);
      expect(res.body.passwordHash).toBeUndefined();
      expect((await doc(who))?.phone).toBe('+84 912-345.67' + i);
    }
  });

  it('Trường ngoài 3 trường => 400, không đổi gì (kể cả avatarURL viết sai, qualification, role)', async () => {
    for (const body of [
      { avatarURL: AVATAR },
      { qualification: 'Thạc sĩ' },
      { teacherNote: 'tự sửa' },
      { role: 'admin' },
      { branchId: '507f1f77bcf86cd799439011' },
      { hasScholarship: true },
    ]) {
      await patchAs('teacher', body).expect(400);
    }
    const t = await doc('teacher');
    expect(t?.role).toBe(UserRole.Teacher);
    expect(t?.teacherNote).toBe('ghi chú trung tâm');
  });

  it('name rỗng / chỉ khoảng trắng / quá 100 ký tự => 400', async () => {
    for (const name of ['', '   ', 'a'.repeat(101)]) {
      await patchAs('student', { name }).expect(400);
    }
  });

  it('phone "" => xoá số (unset); 2 người cùng xoá không trùng', async () => {
    for (const who of ['student', 'parent']) {
      const res = await patchAs(who, { phone: '' }).expect(200);
      expect(res.body.phone).toBeUndefined();
      const d = await doc(who);
      expect(d && 'phone' in d).toBe(false);
    }
  });

  it('phone sai định dạng / quá dài => 400; trùng SĐT người khác => 409', async () => {
    for (const phone of ['abc', '09<script>', '1'.repeat(21), '12']) {
      await patchAs('student', { phone }).expect(400);
    }
    const teacherPhone = (await doc('teacher'))?.phone as string;
    const res = await patchAs('student', { phone: teacherPhone }).expect(409);
    expect(res.body.message).toBe('Số điện thoại này đã được sử dụng');
  });

  it('avatarUrl: data URI / http / javascript: / không phải URL / quá dài => 400', async () => {
    for (const avatarUrl of [
      'data:image/png;base64,iVBORw0KGgo=',
      'http://res.cloudinary.com/demo/a.jpg',
      'javascript:alert(1)',
      'không phải url',
      `https://res.cloudinary.com/${'a'.repeat(500)}.jpg`,
    ]) {
      await patchAs('parent', { avatarUrl }).expect(400);
    }
  });

  it('avatarUrl chỉ nhận Cloudinary của trung tâm: me/profile, POST /users, PATCH /users/:id', async () => {
    const original = process.env.CLOUDINARY_CLOUD_NAME;
    process.env.CLOUDINARY_CLOUD_NAME = 'trungtam';
    try {
      const own =
        'https://res.cloudinary.com/trungtam/image/upload/v1/avatars/a.jpg';
      const bad = [
        'https://res.cloudinary.com/khac/image/upload/v1/a.jpg',
        'https://evil.example/trungtam/image/upload/a.jpg',
        'https://res.cloudinary.com/trungtam/raw/upload/a.html',
      ];
      await patchAs('parent', { avatarUrl: own }).expect(200);
      for (const avatarUrl of bad) {
        await patchAs('parent', { avatarUrl }).expect(400);
      }

      const admin = { Authorization: `Bearer ${tokens.admin}` };
      const studentId = String((await doc('student'))?._id);
      for (const avatarUrl of bad) {
        await http()
          .patch(`/users/${studentId}`)
          .set(admin)
          .send({ avatarUrl })
          .expect(400);
        await http()
          .post('/users')
          .set(admin)
          .send({
            name: 'HS ảnh lạ',
            email: 'hs-anh@me.test',
            role: UserRole.Student,
            avatarUrl,
          })
          .expect(400);
      }
      await http()
        .patch(`/users/${studentId}`)
        .set(admin)
        .send({ avatarUrl: own })
        .expect(200);
      expect((await doc('student'))?.avatarUrl).toBe(own);
    } finally {
      if (original === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
      else process.env.CLOUDINARY_CLOUD_NAME = original;
    }
  });
});
