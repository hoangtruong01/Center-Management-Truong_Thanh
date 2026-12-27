/**
 * DAT-06: mã HS/GV/PH cấp bằng bộ đếm, không trùng, qua 9999 vẫn đúng.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import { AppModule } from '../src/app.module';
import { UsersService } from '../src/users/users.service';
import { UserRole } from '../src/common/enums/role.enum';

describe('DAT-06: sinh mã HS/GV/PH (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<any>;
  let counters: Model<any>;
  let service: UsersService;
  let n = 0;

  const create = (role: UserRole, extra: object = {}): Promise<any> =>
    service.create({
      name: 'X', email: `u${++n}@d6.test`, password: 'Test123!', role, ...extra,
    } as any);
  const insert = (doc: object) =>
    users.collection.insertOne({ name: 'Cũ', email: `cu${++n}@d6.test`, ...doc });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
    users = app.get(getModelToken('User'));
    counters = app.get(getModelToken('Counter'));
    service = app.get(UsersService);
    await users.createIndexes();
  });
  beforeEach(async () => {
    await Promise.all([users.deleteMany({}), counters.deleteMany({})]);
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('database trống: HS0001, GV0001', async () => {
    expect((await create(UserRole.Student)).studentCode).toBe('HS0001');
    expect((await create(UserRole.Teacher)).teacherCode).toBe('GV0001');
    expect((await create(UserRole.Student)).studentCode).toBe('HS0002');
  });

  it('đã có HS9999: tiếp theo HS10000, HS10001', async () => {
    await insert({ role: 'student', studentCode: 'HS9999' });
    await insert({ role: 'student', studentCode: 'HS0100' });
    await insert({ role: 'student', studentCode: 'HS-LA' }); // mã lạ: bỏ qua
    expect((await create(UserRole.Student)).studentCode).toBe('HS10000');
    expect((await create(UserRole.Student)).studentCode).toBe('HS10001');
  });

  it('đã có cả HS9999 và HS10000 khi chưa có bộ đếm: HS10001', async () => {
    await insert({ role: 'student', studentCode: 'HS9999' });
    await insert({ role: 'student', studentCode: 'HS10000' });
    expect((await create(UserRole.Student)).studentCode).toBe('HS10001');
  });

  it('tạo song song 20 HS (bộ đếm chưa có): không trùng mã', async () => {
    const created = await Promise.all(Array.from({ length: 20 }, () => create(UserRole.Student)));
    const codes = created.map((u) => u.studentCode).sort();
    expect(codes).toEqual(
      Array.from({ length: 20 }, (_, i) => `HS${String(i + 1).padStart(4, '0')}`),
    );
  });

  it('mã được nhập thẳng vào database sau khi có bộ đếm: tự bắt kịp', async () => {
    await create(UserRole.Student);
    for (let i = 2; i <= 9; i++) await insert({ role: 'student', studentCode: `HS000${i}` });
    expect((await create(UserRole.Student)).studentCode).toBe('HS0010');
  });

  it('PH không tìm thấy con: mã lớn hơn mọi mã PH đang có, kể cả mã theo con', async () => {
    await insert({ role: 'parent', parentCode: 'PH0007-2' });
    const ph = () => create(UserRole.Parent, { childEmail: 'khong-co@d6.test' });
    expect((await ph()).parentCode).toBe('PH0008');
    await insert({ role: 'parent', parentCode: 'PH0012' });
    expect((await ph()).parentCode).toBe('PH0013');
  });
});
