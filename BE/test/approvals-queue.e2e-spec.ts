/**
 * ACC-02: hàng duyệt của admin (liên hệ, quên mật khẩu, đăng ký).
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { ApprovalsService } from '../src/approvals/approvals.service';
import { UsersService } from '../src/users/users.service';

describe('ACC-02: hàng duyệt (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<any>;
  let approvals: Model<any>;
  let service: ApprovalsService;
  let passwordHash: string;
  const tokens: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const call = (method: 'get' | 'post' | 'patch', url: string, body?: object, who = 'admin') =>
    http()[method](url).set('Authorization', `Bearer ${tokens[who]}`).send(body);
  const list = (query = '') => call('get', `/admin/approvals${query}`);
  const login = (email: string, password = 'Test123!') =>
    http().post('/auth/login').send({ email, password });
  const makeUser = async (key: string, role: string, status = 'active') =>
    String(
      (
        await users.create({
          name: `Tên ${key}`, email: `${key}@acc.test`, passwordHash, role, status,
        })
      )._id,
    );
  const pendingStudent = async (key: string) => {
    const id = await makeUser(key, 'student', 'pending');
    await service.createRegisterRequest(id);
    return id;
  };

  /**
   * Hai yêu cầu tạo trong cùng một mili giây xếp theo _id, mà _id của yêu cầu quên mật khẩu do
   * database sinh nên không theo thứ tự tạo.
   */
  const nextMs = () => new Promise((resolve) => setTimeout(resolve, 3));

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    users = app.get(getModelToken('User'));
    approvals = app.get(getModelToken('ApprovalRequest'));
    service = app.get(ApprovalsService);
    passwordHash = await bcrypt.hash('Test123!', 4);
    await makeUser('admin', 'admin');
    await makeUser('gv', 'teacher');
    for (const who of ['admin', 'gv']) tokens[who] = (await login(`${who}@acc.test`)).body.accessToken;
  });
  beforeEach(async () => {
    await approvals.deleteMany({});
    await users.deleteMany({ email: { $nin: ['admin@acc.test', 'gv@acc.test'] } });
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('danh sách: đủ trường, mới nhất trước, không có yêu cầu chuyển lớp, có số đang chờ', async () => {
    const hs = await makeUser('hs', 'student');
    await service.createContactRequest({
      name: 'Chị Lan', phone: '0900000001', message: 'Hỏi học phí', type: 'support',
    });
    await nextMs();
    await service.createPasswordResetRequest(hs, 'hs@acc.test');
    await nextMs();
    const moi = await pendingStudent('moi');
    await approvals.create({ type: 'class_transfer', status: 'pending', metadata: {} });

    const { status, body } = await list();
    expect(status).toBe(200);
    expect(body).toMatchObject({
      total: 3, page: 1, limit: 20,
      pendingCounts: { contact: 1, password_reset: 1, register: 1, total: 3 },
    });
    expect(body.items.map((i: any) => i.type)).toEqual(['register', 'password_reset', 'contact']);
    expect(body.items[0]).toMatchObject({
      userId: moi, name: 'Tên moi', email: 'moi@acc.test', role: 'student', status: 'pending',
    });
    expect(body.items[2]).toEqual({
      _id: expect.any(String), createdAt: expect.any(String), type: 'contact', status: 'pending',
      userId: null, name: 'Chị Lan', email: null, phone: '0900000001', role: null,
      branchId: null, branchName: null, contactType: 'support', message: 'Hỏi học phí', resolvedAt: null, resolvedByName: null, note: null,
    });
    expect((await call('get', '/admin/approvals/pending-count')).body).toEqual(body.pendingCounts);
  });

  it('lọc loại, trạng thái, tìm kiếm, phân trang; tham số sai => 400', async () => {
    const hs = await makeUser('hs', 'student');
    await service.createPasswordResetRequest(hs, 'hs@acc.test');
    for (let i = 1; i <= 3; i++) {
      await service.createContactRequest({
        name: `Khách ${i}`, email: `k${i}@x.vn`, message: 'a.b (c)', type: 'other',
      });
    }
    const total = async (q: string) => (await list(q)).body.total;
    expect(await total('?type=contact')).toBe(3);
    expect(await total('?type=contact,password_reset')).toBe(4);
    expect(await total('?status=resolved')).toBe(0);
    expect(await total('?q=T%C3%AAn%20hs')).toBe(1); // theo tên tài khoản
    expect(await total('?q=k2@X.vn')).toBe(1);
    expect(await total(`?q=${encodeURIComponent('b (')}`)).toBe(3); // ký tự regex
    const p2 = (await list('?type=contact&limit=2&page=2')).body;
    expect(p2).toMatchObject({ total: 3, page: 2, limit: 2 });
    expect(p2.items.map((i: any) => i.name)).toEqual(['Khách 1']);
    for (const bad of ['?type=class_transfer', '?status=x', '?limit=101', '?page=0', '?type=']) {
      expect((await list(bad)).status).toBe(400);
    }
  });

  it('mỗi yêu cầu ở một cơ sở khác nhau: dòng nào cũng có tên cơ sở', async () => {
    const branches = await app.get<Model<any>>(getModelToken('Branch')).create(
      [1, 2, 3, 4, 5, 6].map((i) => ({ name: `Cơ sở ${i}` })),
    );
    for (const [i, b] of branches.entries()) {
      await users.updateOne({ _id: await pendingStudent(`hs${i}`) }, { branchId: String(b._id) });
    }
    const { body } = await list();
    expect(body.items.map((i: any) => i.branchName).sort()).toEqual(branches.map((b: any) => b.name));
  });

  it('cơ sở của tài khoản: có tên; chưa gán, đã xoá hoặc id cũ sai dạng thì null, không lỗi', async () => {
    const branches: Model<any> = app.get(getModelToken('Branch'));
    const [a, gone] = await branches.create([{ name: 'Cơ sở A' }, { name: 'Cơ sở đã xoá' }]);
    await branches.deleteOne({ _id: gone._id });
    const [A, GONE] = [String(a._id), String(gone._id)];
    for (const [key, branchId] of Object.entries({ co: A, cung: A, xoa: GONE, sai: 'co-so-1', trong: '', chua: undefined })) {
      await users.updateOne({ _id: await pendingStudent(key) }, { $set: { branchId } });
    }
    const quen = await makeUser('quen', 'parent');
    await users.updateOne({ _id: quen }, { branchId: A });
    await service.createPasswordResetRequest(quen, 'quen@acc.test');

    const { status, body } = await list();
    expect(status).toBe(200);
    expect(
      Object.fromEntries(body.items.map((i: any) => [i.name, [i.branchId, i.branchName]])),
    ).toEqual({
      'Tên co': [A, 'Cơ sở A'],
      'Tên cung': [A, 'Cơ sở A'],
      'Tên quen': [A, 'Cơ sở A'],
      'Tên xoa': [GONE, null],
      'Tên sai': ['co-so-1', null],
      'Tên trong': [null, null],
      'Tên chua': [null, null],
    });
    // Phản hồi khi đóng yêu cầu cũng có cơ sở.
    const req = body.items.find((i: any) => i.name === 'Tên quen');
    const done = await call('patch', `/admin/approvals/${req._id}/resolve`, {});
    expect(done.body).toMatchObject({ status: 'resolved', branchId: A, branchName: 'Cơ sở A' });
  });

  it('status=closed: mọi yêu cầu đã xử lý, không có yêu cầu đang chờ và chuyển lớp', async () => {
    const mk = (type: string, status: string) =>
      approvals.create({ type, status, metadata: { name: `${type} ${status}` } });
    await mk('contact', 'resolved');
    await mk('register', 'approved');
    await mk('register', 'rejected');
    await mk('contact', 'pending');
    await mk('class_transfer', 'approved');
    const { status, body } = await list('?status=closed');
    expect(status).toBe(200);
    expect(body).toMatchObject({ total: 3, pendingCounts: { total: 1 } });
    expect(body.items.map((i: any) => i.status)).toEqual(['rejected', 'approved', 'resolved']);
    expect((await list('?status=closed&type=contact')).body.total).toBe(1);
    expect((await list('?status=closed&q=approved')).body.total).toBe(1);
  });

  it('đóng yêu cầu liên hệ: resolved kèm ghi chú, lần 2 => 409', async () => {
    const c = await service.createContactRequest({
      name: 'A', phone: '09', message: 'm', type: 'other',
    });
    const url = `/admin/approvals/${String(c._id)}/resolve`;
    const res = await call('patch', url, { note: '  Đã gọi lại  ' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'resolved', note: 'Đã gọi lại', resolvedByName: 'Tên admin',
      resolvedAt: expect.any(String),
    });
    const again = await call('patch', url, {});
    expect([again.status, again.body.code]).toEqual([409, 'REQUEST_ALREADY_PROCESSED']);
    expect((await list()).body.total).toBe(0);
    expect((await list('?status=all')).body.total).toBe(1);
  });

  it('đóng yêu cầu: đăng ký => 400, chuyển lớp/không có/id sai => 404, ghi chú quá dài => 400', async () => {
    await pendingStudent('x');
    const reg: any = await approvals.findOne({ type: 'register' });
    const res = await call('patch', `/admin/approvals/${reg._id}/resolve`, {});
    expect([res.status, res.body.code]).toEqual([400, 'APPROVAL_TYPE_NOT_RESOLVABLE']);
    const t = await approvals.create({ type: 'class_transfer', status: 'pending', metadata: {} });
    for (const id of [String(t._id), new Types.ObjectId().toString(), 'sai']) {
      expect((await call('patch', `/admin/approvals/${id}/resolve`, {})).status).toBe(404);
    }
    const long = await call('patch', `/admin/approvals/${reg._id}/resolve`, { note: 'x'.repeat(501) });
    expect(long.status).toBe(400);
  });

  it('đặt lại mật khẩu: tự đóng yêu cầu của đúng người đó; đóng lỗi vẫn trả mật khẩu tạm', async () => {
    const [a, b] = [await makeUser('a', 'student'), await makeUser('b', 'student')];
    await service.createPasswordResetRequest(a, 'a@acc.test');
    await service.createPasswordResetRequest(b, 'b@acc.test');
    expect((await call('post', `/users/${a}/reset-password`)).status).toBe(201);
    expect(await approvals.findOne({ userId: a }).lean()).toMatchObject({ status: 'resolved' });
    expect(await approvals.findOne({ userId: b }).lean()).toMatchObject({ status: 'pending' });

    jest
      .spyOn(app.get(UsersService), 'resolvePasswordResetRequests')
      .mockRejectedValue(new Error('x'));
    const res = await call('post', `/users/${b}/reset-password`);
    expect(res.status).toBe(201);
    expect(res.body.tempPassword).toEqual(expect.any(String));
  });

  it('từ chối đăng ký: tài khoản khoá, không đăng nhập được, có lý do trong danh sách', async () => {
    const id = await pendingStudent('hs1');
    const res = await call('post', '/admin/reject-user', { userId: id, reason: 'Sai thông tin' });
    expect([res.status, res.body]).toEqual([201, { userId: id, status: 'rejected' }]);
    expect((await users.findById(id).lean() as any).status).toBe('locked');
    expect((await login('hs1@acc.test')).status).toBe(401);
    expect((await list('?status=rejected')).body.items).toMatchObject([
      { userId: id, note: 'Sai thông tin', resolvedByName: 'Tên admin' },
    ]);
    for (const url of ['/admin/reject-user', '/admin/approve-user']) {
      const again = await call('post', url, { userId: id, ...(url.includes('reject') && { reason: 'Sai thông tin' }) });
      expect(again.status).toBe(409);
    }
    expect((await users.findById(id).lean() as any).status).toBe('locked');
  });

  it('từ chối: thiếu lý do hoặc quá ngắn => 400, không có yêu cầu => 404', async () => {
    const id = await pendingStudent('hs1');
    for (const reason of [undefined, '   abc  ']) {
      expect((await call('post', '/admin/reject-user', { userId: id, reason })).status).toBe(400);
    }
    const none = { userId: new Types.ObjectId().toString(), reason: 'Sai thông tin' };
    expect((await call('post', '/admin/reject-user', none)).status).toBe(404);
  });

  it('duyệt và từ chối song song: chỉ một bên thắng, tài khoản khớp với kết quả', async () => {
    for (let i = 0; i < 5; i++) {
      const id = await pendingStudent(`p${i}`);
      const [ok, no] = await Promise.all([
        call('post', '/admin/approve-user', { userId: id }),
        call('post', '/admin/reject-user', { userId: id, reason: 'Sai thông tin' }),
      ]);
      expect([ok.status, no.status].sort()).toEqual([201, 409]);
      const u: any = await users.findById(id).lean();
      expect(u.status).toBe(ok.status === 201 ? 'active' : 'locked');
    }
  });

  it('đổi tài khoản lỗi: yêu cầu về chờ duyệt; dừng giữa chừng: duyệt lại là xong', async () => {
    const id = await pendingStudent('hs1');
    jest.spyOn(app.get(UsersService), 'update').mockRejectedValueOnce(new Error('x'));
    expect((await call('post', '/admin/approve-user', { userId: id })).status).toBe(500);
    expect(await approvals.findOne({ userId: id }).lean()).toMatchObject({ status: 'pending' });

    await approvals.updateOne({ userId: id }, { status: 'approved' });
    expect((await call('post', '/admin/approve-user', { userId: id })).status).toBe(201);
    expect((await login('hs1@acc.test')).status).toBe(201);
  });

  it('tài khoản đã xoá: vẫn từ chối được để dọn hàng chờ', async () => {
    const id = await pendingStudent('hs1');
    await users.deleteOne({ _id: id });
    expect((await list()).body.items[0]).toMatchObject({ name: null, role: null });
    const res = await call('post', '/admin/reject-user', { userId: id, reason: 'Tài khoản đã xoá' });
    expect(res.status).toBe(201);
    expect((await list()).body.total).toBe(0);
  });

  it('không phải admin => 403', async () => {
    expect((await call('get', '/admin/approvals', undefined, 'gv')).status).toBe(403);
    expect((await call('get', '/admin/approvals/pending-count', undefined, 'gv')).status).toBe(403);
    expect((await call('post', '/admin/reject-user', {}, 'gv')).status).toBe(403);
  });
});
