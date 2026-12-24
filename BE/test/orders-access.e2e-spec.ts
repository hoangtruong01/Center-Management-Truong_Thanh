import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { OrdersModule } from '../src/orders/orders.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { Order, OrderDocument, OrderStatus } from '../src/orders/schemas/order.schema';

/**
 * /orders (module chưa mount trong AppModule; test tự gắn vào): GET/DELETE /orders/:id
 * chỉ cho admin hoặc chủ đơn, đơn người khác trả 404 chung (SEC-04), và không lộ
 * passwordHash / email của người đặt.
 */
describe('Orders: quyền xem / huỷ đơn (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let orders: Model<OrderDocument>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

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
      imports: [AppModule, OrdersModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    orders = app.get<Model<OrderDocument>>(getModelToken(Order.name));
    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const passwordHash = await bcrypt.hash('Test123!', 10);
    for (const [key, role] of [
      ['admin', UserRole.Admin],
      ['teacher', UserRole.Teacher],
      ['owner', UserRole.Student],
      ['other', UserRole.Student],
      ['parent', UserRole.Parent],
    ] as const) {
      const u = await users.create({
        name: key,
        email: `${key}@orders.test`,
        passwordHash,
        role,
        status: UserStatus.Active,
      });
      ids[key] = u._id.toString();
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@orders.test`, password: 'Test123!' })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  const newOrder = async (owner = 'owner') =>
    (
      await orders.create({
        studentId: new Types.ObjectId(ids[owner]),
        studentName: owner,
        items: [{ classId: new Types.ObjectId(), className: 'Toán 6A', classFee: 1000 }],
        baseAmount: 1000,
        finalAmount: 1000,
        status: OrderStatus.PENDING_PAYMENT,
      })
    )._id.toString();

  describe('GET /orders/:id', () => {
    it('chủ đơn xem được; chỉ kèm tên người đặt, không lộ passwordHash/email', async () => {
      const id = await newOrder();
      const res = await http().get(`/orders/${id}`).set(as('owner')).expect(200);
      expect(res.body.studentId).toEqual({ _id: ids.owner, name: 'owner' });
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|@orders\.test/);
    });

    it('admin xem được mọi đơn', async () => {
      const id = await newOrder();
      await http().get(`/orders/${id}`).set(as('admin')).expect(200);
    });

    it('HS khác / PH không phải chủ đơn => 404 giống đơn không tồn tại', async () => {
      const id = await newOrder();
      const other = await http().get(`/orders/${id}`).set(as('other')).expect(404);
      await http().get(`/orders/${id}`).set(as('parent')).expect(404);
      const missing = await http()
        .get(`/orders/${new Types.ObjectId()}`)
        .set(as('other'))
        .expect(404);
      expect(other.body.message).toBe(missing.body.message);
      await http().get('/orders/khong-phai-id').set(as('owner')).expect(404);
    });

    it('PH xem được đơn do chính PH đặt', async () => {
      const id = await newOrder('parent');
      await http().get(`/orders/${id}`).set(as('parent')).expect(200);
    });

    it('GV không có quyền route => 403', async () => {
      const id = await newOrder();
      await http().get(`/orders/${id}`).set(as('teacher')).expect(403);
    });
  });

  describe('DELETE /orders/:id', () => {
    it('HS huỷ đơn của HS khác => 404, đơn giữ nguyên', async () => {
      const id = await newOrder();
      await http().delete(`/orders/${id}`).set(as('other')).send({ reason: 'x' }).expect(404);
      expect((await orders.findById(id).lean())?.status).toBe(OrderStatus.PENDING_PAYMENT);
    });

    it('chủ đơn huỷ được; admin huỷ được đơn bất kỳ', async () => {
      const mine = await newOrder();
      await http().delete(`/orders/${mine}`).set(as('owner')).send({ reason: 'đổi ý' }).expect(200);
      expect((await orders.findById(mine).lean())?.status).toBe(OrderStatus.CANCELLED);

      const any = await newOrder();
      await http().delete(`/orders/${any}`).set(as('admin')).expect(200);
      expect((await orders.findById(any).lean())?.status).toBe(OrderStatus.CANCELLED);
    });
  });
});
