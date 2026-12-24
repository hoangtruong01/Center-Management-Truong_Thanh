import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { ClassEntity, ClassDocument } from '../src/classes/schemas/class.schema';
import {
  Notification,
  NotificationDocument,
} from '../src/notifications/schemas/notification.schema';
import {
  PayoutStatus,
  TeacherPayout,
  TeacherPayoutDocument,
} from '../src/finance/schemas/teacher-payout.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * POST /admin/finance/payroll/payout: kiểm dữ liệu (lỗi tiếng Việt kèm code), và
 * báo lại sau khi GV đã xác nhận: cùng số tiền thì giữ "đã xác nhận", đổi số tiền
 * thì đưa về "chờ xác nhận" và báo GV.
 */
describe('Finance: báo lương giáo viên (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let payouts: Model<TeacherPayoutDocument>;
  let notifs: Model<NotificationDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const notify = (body: Record<string, unknown>, who = 'admin') =>
    http().post('/admin/finance/payroll/payout').set(as(who)).send(body);
  const confirm = (payoutId: string) =>
    http().post(`/admin/finance/payroll/confirm/${payoutId}`).set(as('teacher'));
  const payoutNotifs = () =>
    notifs.countDocuments({ userId: new Types.ObjectId(ids.teacher), dedupeKey: /^payout:/ });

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
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    payouts = app.get<Model<TeacherPayoutDocument>>(getModelToken(TeacherPayout.name));
    notifs = app.get<Model<NotificationDocument>>(getModelToken(Notification.name));
    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const classes = app.get<Model<ClassDocument>>(getModelToken(ClassEntity.name));

    const passwordHash = await bcrypt.hash('Test123!', 10);
    for (const [key, role] of [
      ['admin', UserRole.Admin],
      ['teacher', UserRole.Teacher],
    ] as const) {
      const u = await users.create({
        name: key,
        email: `${key}@payout.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
      });
      ids[key] = u._id.toString();
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@payout.test`, password: 'Test123!' })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
    const [otherTeacher, lockedTeacher, student] = await users.create([
      { name: 'GV khác', email: 'other@payout.test', passwordHash, role: UserRole.Teacher, status: UserStatus.Active },
      { name: 'GV đã khoá', email: 'locked@payout.test', passwordHash, role: UserRole.Teacher, status: UserStatus.Locked },
      { name: 'HS', email: 'hs@payout.test', passwordHash, role: UserRole.Student, status: UserStatus.Active },
    ]);
    ids.otherTeacher = otherTeacher._id.toString();
    ids.lockedTeacher = lockedTeacher._id.toString();
    ids.student = student._id.toString();

    const [c1, c2, c3, c4] = await classes.create([
      { name: 'Lớp lương 1', teacherId: new Types.ObjectId(ids.teacher), studentIds: [] },
      { name: 'Lớp lương 2', teacherId: new Types.ObjectId(ids.teacher), studentIds: [] },
      { name: 'Lớp GV khác', teacherId: otherTeacher._id, studentIds: [] },
      { name: 'Lớp GV đã khoá', teacherId: lockedTeacher._id, studentIds: [] },
    ]);
    ids.class1 = c1._id.toString();
    ids.class2 = c2._id.toString();
    ids.otherClass = c3._id.toString();
    ids.lockedClass = c4._id.toString();
    // Lớp cũ lưu teacherId dạng chuỗi (bỏ qua cast của Mongoose)
    const legacy = new Types.ObjectId();
    await classes.collection.insertOne({
      _id: legacy,
      name: 'Lớp dữ liệu cũ',
      teacherId: ids.teacher,
      studentIds: [],
    });
    ids.legacyClass = legacy.toString();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('kiểm dữ liệu', () => {
    const valid = () => ({
      teacherId: ids.teacher,
      classId: ids.class2,
      blockNumber: 1,
      amount: 1_000_000,
    });

    it.each([
      ['amount = 0', { amount: 0 }, 'Số tiền phải lớn hơn 0'],
      ['amount âm', { amount: -5 }, 'Số tiền phải lớn hơn 0'],
      ['amount lẻ', { amount: 1500.5 }, 'Số tiền phải là số nguyên (VNĐ)'],
      ['amount là chữ', { amount: 'abc' }, 'Số tiền phải là số nguyên (VNĐ)'],
      ['amount quá trần', { amount: 600_000_000 }, 'Số tiền không được vượt quá 500.000.000 VNĐ'],
      ['blockNumber = 0', { blockNumber: 0 }, 'Đợt lương phải từ 1 trở lên'],
      ['blockNumber lẻ', { blockNumber: 1.5 }, 'Đợt lương phải là số nguyên'],
      ['blockNumber là chữ', { blockNumber: 'x' }, 'Đợt lương phải là số nguyên'],
      ['teacherId sai', { teacherId: 'abc' }, 'Mã giáo viên không hợp lệ'],
      ['classId sai', { classId: '123' }, 'Mã lớp học không hợp lệ'],
    ])('%s => 400 INVALID_PAYOUT_INPUT', async (_label, patch, message) => {
      const res = await notify({ ...valid(), ...patch }).expect(400);
      expect(res.body).toMatchObject({
        statusCode: 400,
        code: 'INVALID_PAYOUT_INPUT',
        message,
      });
    });

    it('thiếu nhiều trường => message là lỗi đầu, details đủ danh sách', async () => {
      const res = await notify({}).expect(400);
      expect(res.body.code).toBe('INVALID_PAYOUT_INPUT');
      expect(typeof res.body.message).toBe('string');
      expect(res.body.details.length).toBeGreaterThan(1);
    });

    it('dữ liệu sai không tạo bản ghi lương, không báo GV', async () => {
      expect(await payouts.countDocuments({ classId: new Types.ObjectId(ids.class2) })).toBe(0);
      expect(await payoutNotifs()).toBe(0);
    });

    it('web cũ gửi kèm paymentDate vẫn được nhận (server bỏ qua giá trị này)', async () => {
      const res = await notify({ ...valid(), paymentDate: '2020-01-01T00:00:00.000Z' }).expect(201);
      expect(new Date(res.body.paymentDate).getFullYear()).toBeGreaterThan(2020);
      await payouts.deleteMany({ classId: new Types.ObjectId(ids.class2) });
      await notifs.deleteMany({ dedupeKey: /^payout:/ });
    });

    it('giáo viên gọi => 403', async () => {
      await notify(valid(), 'teacher').expect(403);
    });
  });

  describe('giáo viên và lớp phải khớp', () => {
    const body = (teacherId: string, classId: string) => ({
      teacherId,
      classId,
      blockNumber: 1,
      amount: 1_000_000,
    });

    it.each([
      ['lớp do GV khác dạy', () => body(ids.teacher, ids.otherClass)],
      ['GV đã bị khoá', () => body(ids.lockedTeacher, ids.lockedClass)],
      ['id không phải giáo viên (học sinh)', () => body(ids.student, ids.class1)],
      ['id không phải giáo viên (admin)', () => body(ids.admin, ids.class1)],
      ['GV không tồn tại', () => body(new Types.ObjectId().toString(), ids.class1)],
      ['lớp không tồn tại', () => body(ids.teacher, new Types.ObjectId().toString())],
    ])('%s => 404 "Không tìm thấy dữ liệu", không tạo gì', async (_label, make) => {
      const before = await payouts.countDocuments();
      const res = await notify(make()).expect(404);
      expect(res.body.message).toBe('Không tìm thấy dữ liệu');
      expect(await payouts.countDocuments()).toBe(before);
    });

    it('các trường hợp sai không tạo thông báo cho ai', async () => {
      expect(await notifs.countDocuments({ dedupeKey: /^payout:/ })).toBe(0);
    });

    it('lớp cũ lưu teacherId dạng chuỗi vẫn báo được', async () => {
      const res = await notify(body(ids.teacher, ids.legacyClass)).expect(201);
      expect(res.body.status).toBe(PayoutStatus.NOTIFIED);
      await payouts.deleteMany({ classId: new Types.ObjectId(ids.legacyClass) });
      await notifs.deleteMany({ dedupeKey: /^payout:/ });
    });
  });

  describe('báo lại sau khi giáo viên đã xác nhận', () => {
    const body = (amount: number) => ({
      teacherId: ids.teacher,
      classId: ids.class1,
      blockNumber: 2,
      amount,
    });
    let payoutId: string;

    it('báo lần đầu => chờ xác nhận, 1 thông báo; bấm trùng không báo thêm', async () => {
      const res = await notify(body(2_500_000)).expect(201);
      payoutId = res.body._id;
      expect(res.body.status).toBe(PayoutStatus.NOTIFIED);
      await notify(body(2_500_000)).expect(201);
      expect(await payoutNotifs()).toBe(1);
      expect(await payouts.countDocuments({ classId: new Types.ObjectId(ids.class1) })).toBe(1);
    });

    it('GV xác nhận, admin báo lại cùng số tiền => vẫn "đã xác nhận", không báo mới', async () => {
      await confirm(payoutId).expect(201);
      const confirmed = await payouts.findById(payoutId).lean();
      expect(confirmed?.status).toBe(PayoutStatus.CONFIRMED);

      const res = await notify(body(2_500_000)).expect(201);
      expect(res.body.status).toBe(PayoutStatus.CONFIRMED);
      const after = await payouts.findById(payoutId).lean();
      expect(after?.status).toBe(PayoutStatus.CONFIRMED);
      expect(after?.confirmationDate?.getTime()).toBe(confirmed?.confirmationDate?.getTime());
      expect(await payoutNotifs()).toBe(1);
    });

    it('đổi số tiền => về "chờ xác nhận", bỏ ngày xác nhận, báo GV; GV xác nhận lại được', async () => {
      const res = await notify(body(2_600_000)).expect(201);
      expect(res.body).toMatchObject({ status: PayoutStatus.NOTIFIED, amount: 2_600_000 });
      const after = await payouts.findById(payoutId).lean();
      expect(after?.confirmationDate).toBeUndefined();
      expect(await payoutNotifs()).toBe(2);

      await confirm(payoutId).expect(201);
      expect((await payouts.findById(payoutId).lean())?.status).toBe(PayoutStatus.CONFIRMED);
    });

    it('đổi về số tiền cũ => vẫn là 1 lần báo mới', async () => {
      await notify(body(2_500_000)).expect(201);
      expect((await payouts.findById(payoutId).lean())?.status).toBe(PayoutStatus.NOTIFIED);
      expect(await payoutNotifs()).toBe(3);
    });
  });
});
