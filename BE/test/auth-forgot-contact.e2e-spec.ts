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
import { FORGOT_PASSWORD_MESSAGE } from '../src/auth/auth.service';
import {
  CONTACT_MESSAGE_MAX,
  CONTACT_NAME_MAX,
  CONTACT_PHONE_MAX,
} from '../src/auth/dto/forgot-password.dto';
import {
  ApprovalRequest,
  ApprovalType,
} from '../src/approvals/schemas/approval-request.schema';

/**
 * Route công khai của auth: quên mật khẩu không cho dò email, không làm đầy hàng chờ;
 * form liên hệ admin giới hạn độ dài và loại yêu cầu.
 */
describe('Auth: quên mật khẩu + liên hệ admin (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let approvals: Model<ApprovalRequest>;
  let userId: string;

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    approvals = app.get<Model<ApprovalRequest>>(getModelToken(ApprovalRequest.name));
    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const u = await users.create({
      name: 'HS',
      email: 'hs@forgot.test',
      passwordHash: await bcrypt.hash('Test123!', 10),
      role: UserRole.Student,
      status: UserStatus.Active,
    });
    userId = u._id.toString();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('POST /auth/forgot-password', () => {
    it('email có và không có tài khoản trả y hệt nhau', async () => {
      const known = await http()
        .post('/auth/forgot-password')
        .send({ email: 'hs@forgot.test' })
        .expect(201);
      const unknown = await http()
        .post('/auth/forgot-password')
        .send({ email: 'khong-co@forgot.test' })
        .expect(201);
      expect(known.body).toEqual({ success: true, message: FORGOT_PASSWORD_MESSAGE });
      expect(unknown.body).toEqual(known.body);
    });

    it('gửi nhiều lần chỉ có 1 yêu cầu đang chờ cho mỗi người', async () => {
      for (let i = 0; i < 3; i++) {
        await http().post('/auth/forgot-password').send({ email: 'hs@forgot.test' }).expect(201);
      }
      const pending = await approvals
        .find({ type: ApprovalType.PasswordReset, userId, status: 'pending' })
        .lean();
      expect(pending).toHaveLength(1);
      expect(
        await approvals.countDocuments({ type: ApprovalType.PasswordReset, userId: { $ne: userId } }),
      ).toBe(0);
    });

    it('yêu cầu cũ đã xử lý xong thì gửi lại tạo yêu cầu mới', async () => {
      await approvals.updateMany(
        { type: ApprovalType.PasswordReset, userId },
        { status: 'approved' },
      );
      await http().post('/auth/forgot-password').send({ email: 'hs@forgot.test' }).expect(201);
      expect(
        await approvals.countDocuments({ type: ApprovalType.PasswordReset, userId, status: 'pending' }),
      ).toBe(1);
    });
  });

  describe('POST /auth/contact-admin', () => {
    const valid = {
      name: 'Nguyễn Văn A',
      email: 'a@contact.test',
      phone: '0901234567',
      message: 'Tôi muốn đăng ký',
      type: 'register',
    };
    const contact = (body: Record<string, unknown>) =>
      http().post('/auth/contact-admin').send({ ...valid, ...body });

    it('đúng giới hạn => 201, lưu yêu cầu', async () => {
      await contact({
        name: 'n'.repeat(CONTACT_NAME_MAX),
        phone: '1'.repeat(CONTACT_PHONE_MAX),
        message: 'm'.repeat(CONTACT_MESSAGE_MAX),
      }).expect(201);
      expect(await approvals.countDocuments({ type: ApprovalType.Contact })).toBe(1);
    });

    const last = () =>
      approvals.findOne({ type: ApprovalType.Contact }).sort({ _id: -1 }).lean() as Promise<any>;

    it.each([
      ['chỉ số điện thoại', { email: undefined, phone: '090 123 4567' }, 'email'],
      ['số điện thoại, email là chuỗi rỗng', { email: ' ', phone: '0901234567' }, 'email'],
      ['chỉ email', { phone: undefined }, 'phone'],
      ['email, số điện thoại là chuỗi rỗng', { phone: '' }, 'phone'],
    ])('%s => 201, không lưu trường bỏ trống', async (_name, body, missing) => {
      await contact(body).expect(201);
      const { metadata } = await last();
      expect(metadata).not.toHaveProperty(missing);
      const kept = missing === 'email' ? 'phone' : 'email';
      expect(metadata[kept]).toBe((body as any)[kept] ?? (valid as any)[kept]);
    });

    it.each([
      ['thiếu cả hai', { email: undefined, phone: undefined }],
      ['cả hai rỗng', { email: '', phone: '  ' }],
    ])('%s => 400', async (_name, body) => {
      const res = await contact(body).expect(400);
      expect(res.body.message).toBe('Vui lòng nhập số điện thoại hoặc email');
    });

    it('email sai định dạng => 400 dù có số điện thoại', async () => {
      await contact({ email: 'khong-phai-email' }).expect(400);
    });

    it.each([
      ['name', 'n'.repeat(CONTACT_NAME_MAX + 1)],
      ['phone', '1'.repeat(CONTACT_PHONE_MAX + 1)],
      ['message', 'm'.repeat(CONTACT_MESSAGE_MAX + 1)],
      ['type', 'hack'],
    ])('%s vượt giới hạn / sai loại => 400, không lưu', async (field, value) => {
      const before = await approvals.countDocuments({ type: ApprovalType.Contact });
      await contact({ [field]: value }).expect(400);
      expect(await approvals.countDocuments({ type: ApprovalType.Contact })).toBe(before);
    });
  });
});
