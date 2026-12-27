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
import { ClassEntity } from '../src/classes/schemas/class.schema';
import { Payment } from '../src/payments/schemas/payment.schema';
import { Expense } from '../src/expenses/schemas/expense.schema';

/**
 * status (trường gốc) và isActive của cơ sở luôn được ghi đồng bộ.
 * Web đọc status, app mobile cũ chỉ đọc/ghi isActive.
 */
describe('Branches: đồng bộ status / isActive (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let token: string;
  let seq = 0;
  const PASSWORD = 'Test123!';
  const http = () => request(app.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });

  const createBranch = async (extra: Record<string, unknown> = {}) => {
    const res = await http()
      .post('/branches')
      .set(auth())
      .send({ name: `Cơ sở ${++seq}`, ...extra })
      .expect(201);
    return res.body as { _id: string; status: string; isActive: boolean };
  };
  const patch = (id: string, body: Record<string, unknown>) =>
    http().patch(`/branches/${id}`).set(auth()).send(body);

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

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    await users.create({
      name: 'admin',
      email: 'admin@branch-status.test',
      passwordHash: await bcrypt.hash(PASSWORD, 10),
      role: UserRole.Admin,
      status: UserStatus.Active,
    });
    const res = await http()
      .post('/auth/login')
      .send({ email: 'admin@branch-status.test', password: PASSWORD })
      .expect(201);
    token = res.body.accessToken;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('tạo không kèm cờ => active / true', async () => {
    const b = await createBranch();
    expect(b).toMatchObject({ status: 'active', isActive: true });
  });

  it('tạo với status "inactive" => isActive false', async () => {
    const b = await createBranch({ status: 'inactive' });
    expect(b).toMatchObject({ status: 'inactive', isActive: false });
  });

  it('app cũ chỉ gửi isActive=false => web thấy status "inactive" (cả trong GET /branches)', async () => {
    const b = await createBranch();
    const res = await patch(b._id, { isActive: false }).expect(200);
    expect(res.body).toMatchObject({ status: 'inactive', isActive: false });
    const list = await http().get('/branches').expect(200);
    const row = list.body.find((x: { _id: string }) => x._id === b._id);
    expect(row).toMatchObject({ status: 'inactive', isActive: false });
  });

  it('chỉ gửi status => isActive đi theo', async () => {
    const b = await createBranch({ status: 'inactive' });
    const res = await patch(b._id, { status: 'active' }).expect(200);
    expect(res.body).toMatchObject({ status: 'active', isActive: true });
  });

  it('gửi cả hai cờ mâu thuẫn => 200, status thắng', async () => {
    const b = await createBranch();
    const res = await patch(b._id, { status: 'inactive', isActive: true }).expect(200);
    expect(res.body).toMatchObject({ status: 'inactive', isActive: false });
  });

  it('gửi cả hai cờ khớp nhau (app mới) => 200', async () => {
    const b = await createBranch();
    const res = await patch(b._id, { status: 'inactive', isActive: false }).expect(200);
    expect(res.body).toMatchObject({ status: 'inactive', isActive: false });
  });

  it('chỉ sửa tên => giữ nguyên cờ', async () => {
    const b = await createBranch({ status: 'inactive' });
    const res = await patch(b._id, { name: `Đổi tên ${++seq}` }).expect(200);
    expect(res.body).toMatchObject({ status: 'inactive', isActive: false });
  });

  it.each([
    [{ status: 'xyz' }],
    [{ status: 'closed' }],
    [{ isActive: 'yes' }],
  ])('giá trị cờ không hợp lệ %j => 400, không đổi dữ liệu', async (body) => {
    const b = await createBranch();
    await patch(b._id, body).expect(400);
    const res = await http().get(`/branches/${b._id}`).set(auth()).expect(200);
    expect(res.body).toMatchObject({ status: 'active', isActive: true });
  });

  it('id sai định dạng => 404 (không phải 500)', async () => {
    await patch('abc', { name: 'x' }).expect(404);
    const res = await http().get('/branches/abc').set(auth()).expect(404);
    // Web hiện nguyên câu này cho quản trị.
    expect(res.body.message).toBe('Không tìm thấy cơ sở');
  });

  it('id đúng định dạng nhưng không có => 404', async () => {
    await patch(new Types.ObjectId().toString(), { name: 'x' }).expect(404);
  });

  describe('DELETE /branches/:id', () => {
    const del = (id: string) => http().delete(`/branches/${id}`).set(auth());
    // Chèn thẳng vào collection (bỏ qua validate) cho gọn: chỉ cần branchId.
    const insertRaw = (modelName: string, doc: Record<string, unknown>) =>
      app.get<Model<unknown>>(getModelToken(modelName)).collection.insertOne(doc);

    it('cơ sở trống => xoá được', async () => {
      const b = await createBranch();
      await del(b._id).expect(200);
      await http().get(`/branches/${b._id}`).set(auth()).expect(404);
    });

    it.each([
      ['lớp học', ClassEntity.name, 'classes', (id: string) => ({ name: 'Lớp', branchId: new Types.ObjectId(id) })],
      ['tài khoản (branchId lưu chuỗi)', User.name, 'users', (id: string) => ({ name: 'U', email: `u${++seq}@x.test`, branchId: id })],
      ['khoản thu', Payment.name, 'payments', (id: string) => ({ amount: 1, branchId: new Types.ObjectId(id) })],
      ['chi phí', Expense.name, 'expenses', (id: string) => ({ amount: 1, branchId: new Types.ObjectId(id) })],
    ])('còn %s => 409 BRANCH_IN_USE, cơ sở vẫn còn', async (_label, modelName, key, doc) => {
      const b = await createBranch();
      await insertRaw(modelName, doc(b._id));
      const res = await del(b._id).expect(409);
      expect(res.body.code).toBe('BRANCH_IN_USE');
      expect(res.body.message).toBe(
        'Cơ sở còn lớp học hoặc tài khoản. Hãy chuyển sang Tạm ngưng thay vì xoá.',
      );
      expect(res.body.inUse[key]).toBe(1);
      await http().get(`/branches/${b._id}`).set(auth()).expect(200);
    });

    it('id sai định dạng => 404; id không có => 404', async () => {
      await del('abc').expect(404);
      await del(new Types.ObjectId().toString()).expect(404);
    });
  });
});
