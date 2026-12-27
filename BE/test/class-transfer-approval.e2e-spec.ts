/**
 * DAT-04: duyệt chuyển lớp nguyên tử (/admin/class-transfer-requests).
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { ClassesService } from '../src/classes/classes.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { TRANSFER_CLAIM_MS } from '../src/approvals/approvals.service';

const BASE = '/admin/class-transfer-requests';

describe('DAT-04: duyệt chuyển lớp (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<any>;
  let classes: Model<any>;
  let approvals: Model<any>;
  let notifications: Model<any>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let from: string;
  let to: string;
  let other: string;

  const http = () => request(app.getHttpServer());
  const post = (url: string, body: object = {}, who = 'admin') =>
    http().post(url).set('Authorization', `Bearer ${tokens[who]}`).send(body);
  const createRequest = async (toClassId = to) => {
    const res = await post(BASE, {
      studentId: ids.hs, fromClassId: from, toClassId, reason: 'Đổi ca học',
    });
    expect(res.status).toBe(201);
    return res.body._id as string;
  };
  const approve = (id: string) => post(`${BASE}/${id}/approve`);
  const reject = (id: string) => post(`${BASE}/${id}/reject`, { reason: 'Lớp đầy' });
  /** Duyệt mà mất kết nối database ngay sau khi thêm vào lớp mới: HS ở cả hai lớp. */
  const approveHalfway = async (id: string) => {
    const pull = jest
      .spyOn(app.get(ClassesService) as any, 'pullStudent')
      .mockRejectedValueOnce(new Error('mất kết nối'));
    const find = classes.findById.bind(classes);
    let reads = 0;
    const spy = jest.spyOn(classes, 'findById').mockImplementation(((...args: [any]) => {
      // Lần đọc lại lớp cũ để quyết định hoàn tác cũng lỗi.
      if (String(args[0]) === from && pull.mock.calls.length && !reads++) {
        throw new Error('mất kết nối');
      }
      return find(...args);
    }) as any);
    expect((await approve(id)).status).toBe(500);
    spy.mockRestore();
    pull.mockRestore();
    expect(reads).toBe(1);
    expect(await classesOfStudent()).toEqual([from, to].sort());
    expect(await statusOf(id)).toBe('pending');
  };
  const statusOf = async (id: string) => ((await approvals.findById(id).lean()) as any).status;
  const classesOfStudent = async () =>
    ((await classes.find({ studentIds: new Types.ObjectId(ids.hs) }).lean()) as any[])
      .map((c) => String(c._id))
      .sort();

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
    classes = app.get(getModelToken('ClassEntity'));
    approvals = app.get(getModelToken('ApprovalRequest'));
    notifications = app.get(getModelToken('Notification'));
    // Chờ tạo xong index chặn 2 yêu cầu cùng HS chạy song song.
    await Promise.all([notifications.syncIndexes(), approvals.init()]);
    const passwordHash = await bcrypt.hash('Test123!', 4);
    const make = async (key: string, role: string, extra: object = {}) => {
      const u = await users.create({
        name: key, email: `${key}@ct.test`, passwordHash, role, status: 'active', ...extra,
      });
      ids[key] = String(u._id);
    };
    await make('admin', 'admin');
    await make('gv1', 'teacher');
    await make('gv2', 'teacher');
    await make('hs', 'student');
    await make('ph', 'parent', { childEmail: 'hs@ct.test' });
    for (const who of ['admin', 'gv1']) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${who}@ct.test`, password: 'Test123!' });
      tokens[who] = res.body.accessToken;
    }
  });

  beforeEach(async () => {
    await Promise.all([classes, approvals, notifications].map((m) => m.deleteMany({})));
    const mk = async (name: string, teacher: string, studentIds: string[] = [], extra: object = {}) =>
      String(
        (
          await classes.create({
            name, teacherId: ids[teacher], studentIds: studentIds.map((i) => new Types.ObjectId(i)), ...extra,
          })
        )._id,
      );
    from = await mk('Lớp cũ', 'gv1', [ids.hs]);
    to = await mk('Lớp mới', 'gv2');
    other = await mk('Lớp khác', 'gv2');
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('duyệt: chuyển lớp, ghi lịch sử, mỗi người nhận đúng 1 thông báo', async () => {
    const id = await createRequest();
    const res = await approve(id);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ requestId: id, status: 'approved', classId: to });
    expect(await classesOfStudent()).toEqual([to]);
    const saved: any = await approvals.findById(id).lean();
    expect(saved).toMatchObject({ status: 'approved', approvedBy: ids.admin });
    expect(saved.processingAt).toBeUndefined();
    expect(saved.metadata.auditLogs.map((l: any) => l.action)).toEqual(['requested', 'approved', 'executed']);
    const sent: any[] = await notifications.find().lean();
    expect(sent.map((n) => String(n.userId)).sort()).toEqual([ids.gv1, ids.gv2, ids.ph].sort());
  });

  it('5 lần duyệt song song: 1 thành công, còn lại 409, thông báo không nhân đôi', async () => {
    const id = await createRequest();
    const results = await Promise.all(Array.from({ length: 5 }, () => approve(id)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
    expect(results.find((r) => r.status === 409)!.body.code).toBe('REQUEST_ALREADY_PROCESSED');
    expect(await classesOfStudent()).toEqual([to]);
    expect(await notifications.countDocuments()).toBe(3);
  });

  it('2 yêu cầu chuyển cùng HS sang 2 lớp, duyệt song song: HS chỉ ở 1 lớp mới', async () => {
    const [a, b] = [await createRequest(to), await createRequest(other)];
    const results = await Promise.all([approve(a), approve(b)]);
    // Bên thua: 409 khi bên kia đang duyệt, 400 khi bên kia vừa duyệt xong.
    const [ok, lost] = results.map((r) => r.status).sort();
    expect(ok).toBe(201);
    expect([400, 409]).toContain(lost);
    expect(await classesOfStudent()).toEqual([results[0].status === 201 ? to : other]);
    expect([await statusOf(a), await statusOf(b)].sort()).toEqual(['approved', 'pending']);
  });

  it('2 yêu cầu giống hệt nhau (bấm gửi 2 lần), duyệt song song: HS không mất khỏi cả hai lớp', async () => {
    for (let round = 0; round < 5; round++) {
      await classes.updateOne({ _id: from }, { studentIds: [new Types.ObjectId(ids.hs)] });
      await classes.updateOne({ _id: to }, { studentIds: [] });
      await approvals.deleteMany({});
      const a = await createRequest();
      const { _id, createdAt, updatedAt, ...same } = (await approvals.findById(a).lean()) as any;
      const b = String((await approvals.create(same))._id);
      const results = await Promise.all([approve(a), approve(b)]);
      expect(results.some((r) => r.status === 201)).toBe(true);
      for (const r of results.filter((x) => x.status !== 201)) {
        expect([r.status, r.body.code]).toEqual([409, 'STUDENT_TRANSFER_IN_PROGRESS']);
      }
      expect(await classesOfStudent()).toEqual([to]);
      // Yêu cầu còn lại duyệt lại được, không đổi gì thêm.
      for (const id of [a, b]) if ((await statusOf(id)) === 'pending') await approve(id).expect(201);
      expect(await classesOfStudent()).toEqual([to]);
    }
  });

  it('gỡ khỏi lớp cũ xong mà mất phản hồi: HS vẫn ở lớp mới, duyệt lại thì xong', async () => {
    const id = await createRequest();
    const service = app.get(ClassesService) as any;
    const pull = service.pullStudent.bind(service);
    jest.spyOn(service, 'pullStudent').mockImplementationOnce(async (...args: unknown[]) => {
      await pull(...args);
      throw new Error('mất phản hồi');
    });
    expect((await approve(id)).status).toBe(500);
    expect(await classesOfStudent()).toEqual([to]);
    expect((await approve(id)).status).toBe(201);
    expect(await classesOfStudent()).toEqual([to]);
  });

  it('admin tự thêm vào lớp mới và gỡ khỏi lớp cũ trong lúc duyệt: không gỡ mất HS', async () => {
    const id = await createRequest();
    const service = app.get(ClassesService) as any;
    const enroll = service.enrollOne.bind(service);
    jest.spyOn(service, 'enrollOne').mockImplementationOnce(async (...args: unknown[]) => {
      await classes.updateOne({ _id: to }, { $push: { studentIds: new Types.ObjectId(ids.hs) } });
      await classes.updateOne({ _id: from }, { studentIds: [] });
      return enroll(...args);
    });
    expect((await approve(id)).status).toBe(400);
    expect(await classesOfStudent()).toEqual([to]);
  });

  it('chuyển lớp lỗi: yêu cầu về chờ duyệt, HS vẫn ở lớp cũ, duyệt lại được', async () => {
    const id = await createRequest();
    jest
      .spyOn(app.get(ClassesService) as any, 'pullStudent')
      .mockRejectedValueOnce(new Error('mất kết nối'));
    expect((await approve(id)).status).toBe(500);
    expect(await statusOf(id)).toBe('pending');
    expect(await classesOfStudent()).toEqual([from]);
    expect((await approve(id)).status).toBe(201);
    expect(await classesOfStudent()).toEqual([to]);
  });

  it('lớp cũ đã lưu trữ: 409, danh sách lớp cũ giữ nguyên', async () => {
    const id = await createRequest();
    await classes.updateOne({ _id: from }, { archivedAt: new Date() });
    const res = await approve(id);
    expect([res.status, res.body.code]).toEqual([409, 'RECORD_ARCHIVED']);
    expect(await classesOfStudent()).toEqual([from]);
    expect(await statusOf(id)).toBe('pending');
  });

  it('máy chủ dừng sau khi chuyển lớp: hết hạn giữ chỗ thì duyệt lại là xong', async () => {
    const id = await createRequest();
    await app.get(ClassesService).transferStudentBetweenClasses(from, to, ids.hs);
    const at = (msAgo: number) =>
      approvals.updateOne({ _id: id }, { status: 'processing', processingAt: new Date(Date.now() - msAgo) });

    await at(1000);
    expect((await approve(id)).status).toBe(409);
    // Danh sách vẫn báo "chờ duyệt" cho client
    const list = await http().get(`${BASE}?status=pending`).set('Authorization', `Bearer ${tokens.admin}`);
    expect(list.body).toMatchObject([{ _id: id, status: 'pending' }]);

    await at(TRANSFER_CLAIM_MS + 1000);
    expect((await approve(id)).status).toBe(201);
    expect(await classesOfStudent()).toEqual([to]);
    expect(await notifications.countDocuments()).toBe(3);
  });

  it('gửi thông báo lỗi: vẫn duyệt xong', async () => {
    const id = await createRequest();
    jest.spyOn(app.get(NotificationsService), 'createOnce').mockRejectedValue(new Error('x'));
    expect((await approve(id)).status).toBe(201);
    expect(await statusOf(id)).toBe('approved');
  });

  it('trùng lịch với lớp thứ ba: 400, không đổi gì', async () => {
    const schedule = [{ dayOfWeek: 2, startTime: '18:00', endTime: '19:30' }];
    await classes.updateOne({ _id: to }, { schedule });
    const id = await createRequest();
    await classes.updateOne(
      { _id: other },
      { schedule, $addToSet: { studentIds: new Types.ObjectId(ids.hs) } },
    );
    const res = await approve(id);
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('trùng lịch');
    expect(await statusOf(id)).toBe('pending');
    expect(await classesOfStudent()).toEqual([from, other].sort());
  });

  it('duyệt quá chậm, admin khác đã giữ yêu cầu: 409, không thêm HS vào lớp mới', async () => {
    const id = await createRequest();
    const service = app.get(ClassesService);
    const check = service.checkStudentScheduleConflict.bind(service);
    jest.spyOn(service, 'checkStudentScheduleConflict').mockImplementationOnce(async (...args) => {
      await approvals.updateOne({ _id: id }, { processingAt: new Date(Date.now() + 1000) });
      return check(...args);
    });
    expect((await approve(id)).status).toBe(409);
    expect(await classesOfStudent()).toEqual([from]);
    expect(await statusOf(id)).toBe('processing');
  });

  it('duyệt dừng giữa chừng rồi từ chối: HS chỉ còn ở lớp cũ', async () => {
    const id = await createRequest();
    await approveHalfway(id);
    expect((await reject(id)).status).toBe(201);
    expect(await classesOfStudent()).toEqual([from]);
    const saved: any = await approvals.findById(id).lean();
    expect(saved).toMatchObject({ status: 'rejected', metadata: { rejectReason: 'Lớp đầy' } });
    expect(saved.processingAt).toBeUndefined();
    expect(saved.metadata.addedToNewClass).toBeUndefined();
    expect((await reject(id)).body.code).toBe('REQUEST_ALREADY_PROCESSED');
  });

  it('duyệt dừng giữa chừng rồi duyệt lại: xong như thường', async () => {
    const id = await createRequest();
    await approveHalfway(id);
    expect((await approve(id)).status).toBe(201);
    expect(await classesOfStudent()).toEqual([to]);
    expect(((await approvals.findById(id).lean()) as any).metadata.addedToNewClass).toBeUndefined();
  });

  it('máy chủ dừng giữa chừng, duyệt lại bị trùng lịch, rồi từ chối: HS chỉ còn ở lớp cũ và lớp khác', async () => {
    const id = await createRequest();
    // Máy chủ dừng ngay sau khi thêm vào lớp mới: yêu cầu còn "đang duyệt".
    const service = app.get(ClassesService) as any;
    jest.spyOn(service, 'pullStudent').mockImplementationOnce(() => new Promise(() => undefined));
    const stuck = approve(id).timeout(500).catch(() => undefined);
    await stuck;
    expect(await classesOfStudent()).toEqual([from, to].sort());
    expect((await reject(id)).status).toBe(409);
    await approvals.updateOne({ _id: id }, { processingAt: new Date(Date.now() - TRANSFER_CLAIM_MS - 1000) });
    // Quá hạn giữ chỗ cũng phải duyệt lại trước, vì lần duyệt kia có thể vẫn đang chạy.
    expect((await reject(id)).status).toBe(409);

    const schedule = [{ dayOfWeek: 2, startTime: '18:00', endTime: '19:30' }];
    await classes.updateOne({ _id: to }, { schedule });
    await classes.updateOne(
      { _id: other },
      { schedule, $addToSet: { studentIds: new Types.ObjectId(ids.hs) } },
    );
    expect((await approve(id)).status).toBe(400);
    expect((await reject(id)).status).toBe(201);
    expect(await classesOfStudent()).toEqual([from, other].sort());
  });

  it('HS đã ở lớp mới từ trước, hoặc admin tự thêm sau khi duyệt lỗi: từ chối không gỡ', async () => {
    const add = () => classes.updateOne({ _id: to }, { $addToSet: { studentIds: new Types.ObjectId(ids.hs) } });
    const fail = () =>
      jest.spyOn(app.get(ClassesService) as any, 'pullStudent').mockRejectedValueOnce(new Error('x'));
    const a = await createRequest();
    await add();
    fail();
    expect((await approve(a)).status).toBe(500);
    expect((await reject(a)).status).toBe(201);
    expect(await classesOfStudent()).toEqual([from, to].sort());

    await classes.updateOne({ _id: to }, { studentIds: [] });
    const b = await createRequest();
    fail(); // lỗi rồi hoàn tác được: HS không còn ở lớp mới
    expect((await approve(b)).status).toBe(500);
    expect(await classesOfStudent()).toEqual([from]);
    await add();
    expect((await reject(b)).status).toBe(201);
    expect(await classesOfStudent()).toEqual([from, to].sort());
  });

  it('đã chuyển xong mà báo lỗi: từ chối => 409 TRANSFER_ALREADY_DONE, duyệt lại thì xong', async () => {
    const id = await createRequest();
    const service = app.get(ClassesService) as any;
    const pull = service.pullStudent.bind(service);
    jest.spyOn(service, 'pullStudent').mockImplementationOnce(async (...args: unknown[]) => {
      await pull(...args);
      throw new Error('mất phản hồi');
    });
    expect((await approve(id)).status).toBe(500);
    const res = await reject(id);
    expect([res.status, res.body.code]).toEqual([409, 'TRANSFER_ALREADY_DONE']);
    expect(await classesOfStudent()).toEqual([to]);
    expect(await statusOf(id)).toBe('pending');
    expect((await approve(id)).status).toBe(201);
  });

  it('gỡ khỏi lớp mới bị lỗi lúc từ chối: yêu cầu vẫn chờ duyệt, từ chối lại được', async () => {
    const id = await createRequest();
    await approveHalfway(id);
    jest
      .spyOn(app.get(ClassesService) as any, 'pullStudent')
      .mockRejectedValueOnce(new Error('mất kết nối'));
    expect((await reject(id)).status).toBe(500);
    expect(await statusOf(id)).toBe('pending');
    expect((await reject(id)).status).toBe(201);
    expect(await classesOfStudent()).toEqual([from]);
  });

  it('duyệt dừng giữa chừng, rồi duyệt và từ chối cùng lúc: chỉ một bên thắng', async () => {
    for (let round = 0; round < 5; round++) {
      await classes.updateOne({ _id: from }, { studentIds: [new Types.ObjectId(ids.hs)] });
      await classes.updateOne({ _id: to }, { studentIds: [] });
      const id = await createRequest();
      await approveHalfway(id);
      const [a, r] = await Promise.all([approve(id), reject(id)]);
      expect([a.status, r.status].sort()).toEqual([201, 409]);
      expect(await classesOfStudent()).toEqual([a.status === 201 ? to : from]);
      expect(await statusOf(id)).toBe(a.status === 201 ? 'approved' : 'rejected');
    }
  });

  it('từ chối và duyệt song song: chỉ một bên thắng', async () => {
    const id = await createRequest();
    const [a, r] = await Promise.all([approve(id), post(`${BASE}/${id}/reject`, { reason: 'Lớp đầy' })]);
    expect([a.status, r.status].sort()).toEqual([201, 409]);
    expect(await classesOfStudent()).toEqual([a.status === 201 ? to : from]);
    expect(await statusOf(id)).toBe(a.status === 201 ? 'approved' : 'rejected');
  });

  it('duyệt hàng loạt: báo kết quả từng yêu cầu', async () => {
    const good = await createRequest();
    const bad = new Types.ObjectId().toString();
    const res = await post(`${BASE}/bulk-approve`, { requestIds: [good, good, bad] });
    expect(res.body).toMatchObject({ total: 2, success: 1, failed: 1, failures: [{ requestId: bad }] });
  });

  it('id sai hoặc không có: 404; giáo viên: 403', async () => {
    expect((await approve('khong-phai-id')).status).toBe(404);
    expect((await approve(new Types.ObjectId().toString())).status).toBe(404);
    expect((await post(`${BASE}/${from}/approve`, {}, 'gv1')).status).toBe(403);
  });
});
