import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { getModelToken } from '@nestjs/mongoose';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import {
  Notification,
  NotificationDocument,
} from '../src/notifications/schemas/notification.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';
import { ChatGateway } from '../src/chat/chat.gateway';
import { NotificationsService } from '../src/notifications/notifications.service';
import { ClassEntity, ClassDocument } from '../src/classes/schemas/class.schema';

describe('Notifications API (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let notifModel: mongoose.Model<NotificationDocument>;

  let adminToken: string;
  let teacherToken: string;
  let studentToken: string;
  let student2Token: string;
  let parentToken: string;

  let adminId: string;
  let teacherId: string;
  let studentId: string;
  let student2Id: string;
  let parentId: string;
  /** Phụ huynh của student2 (HS không thuộc lớp GV dạy). */
  let parent2Id: string;

  const server = () => app.getHttpServer();
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const login = async (email: string) => {
    const res = await request(server())
      .post('/auth/login')
      .send({ email, password: 'Test123!' });
    return res.body.accessToken as string;
  };

  const seedNotif = (data: Partial<Notification>) =>
    notifModel.create({ title: 'T', body: 'B', read: false, ...data });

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
    app.useGlobalPipes(new ValidationPipe());
    await app.init();

    const userModel = app.get<mongoose.Model<UserDocument>>(
      getModelToken(User.name),
    );
    notifModel = app.get<mongoose.Model<NotificationDocument>>(
      getModelToken(Notification.name),
    );

    const passwordHash = await bcrypt.hash('Test123!', 10);
    const mk = (name: string, email: string, role: UserRole) => ({
      name,
      email,
      passwordHash,
      role,
      status: UserStatus.Active,
    });
    const users = await userModel.create([
      mk('Admin User', 'admin@notif-test.com', UserRole.Admin),
      mk('Teacher User', 'teacher@notif-test.com', UserRole.Teacher),
      mk('Student User', 'student@notif-test.com', UserRole.Student),
      mk('Student Two', 'student2@notif-test.com', UserRole.Student),
      mk('Parent User', 'parent@notif-test.com', UserRole.Parent),
      mk('Parent Two', 'parent2@notif-test.com', UserRole.Parent),
    ]);
    [adminId, teacherId, studentId, student2Id, parentId, parent2Id] = users.map((u) =>
      u._id.toString(),
    );
    // GV dạy lớp có studentId; student2 học lớp khác. parent = PH của studentId,
    // parent2 = PH của student2.
    await userModel.updateOne({ _id: parentId }, { childrenIds: [studentId] });
    await userModel.updateOne({ _id: parent2Id }, { childrenIds: [student2Id] });
    const classModel = app.get<mongoose.Model<ClassDocument>>(
      getModelToken(ClassEntity.name),
    );
    await classModel.create([
      { name: 'Lớp của GV', teacherId, studentIds: [studentId] },
      {
        name: 'Lớp khác',
        teacherId: new mongoose.Types.ObjectId(),
        studentIds: [student2Id],
      },
    ]);

    adminToken = await login('admin@notif-test.com');
    teacherToken = await login('teacher@notif-test.com');
    studentToken = await login('student@notif-test.com');
    student2Token = await login('student2@notif-test.com');
    parentToken = await login('parent@notif-test.com');
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('POST /notifications', () => {
    it('admin gửi cho 1 người', async () => {
      const res = await request(server())
        .post('/notifications')
        .set(auth(adminToken))
        .send({ title: 'Cá nhân', body: 'Nội dung', userId: studentId })
        .expect(201);
      expect(res.body.userId).toBe(studentId);
    });

    it('admin gửi thông báo chung (không userId)', async () => {
      const res = await request(server())
        .post('/notifications')
        .set(auth(adminToken))
        .send({ title: 'Thông báo chung', body: 'Cho tất cả' })
        .expect(201);
      expect(res.body.userId).toBeUndefined();
    });

    it('userId không phải ObjectId bị 400', async () => {
      await request(server())
        .post('/notifications')
        .set(auth(adminToken))
        .send({ title: 'x', body: 'y', userId: 'not-an-id' })
        .expect(400);
    });

    it('giáo viên gửi cho học sinh và phụ huynh được', async () => {
      await request(server())
        .post('/notifications')
        .set(auth(teacherToken))
        .send({ title: 'Nhắc HS', body: 'Hạn nộp bài', userId: studentId })
        .expect(201);
      await request(server())
        .post('/notifications')
        .set(auth(teacherToken))
        .send({ title: 'Nhắc PH', body: 'Điểm danh', userId: parentId })
        .expect(201);
    });

    it('giáo viên không có userId bị 400, không tạo thông báo chung', async () => {
      const before = await notifModel.countDocuments({ userId: null });
      await request(server())
        .post('/notifications')
        .set(auth(teacherToken))
        .send({ title: 'Chung', body: 'Không được' })
        .expect(400);
      expect(await notifModel.countDocuments({ userId: null })).toBe(before);
    });

    it('giáo viên gửi cho admin, giáo viên hoặc id không tồn tại: cùng 404 (SEC-04)', async () => {
      for (const userId of [
        adminId,
        teacherId,
        new mongoose.Types.ObjectId().toString(),
      ]) {
        await request(server())
          .post('/notifications')
          .set(auth(teacherToken))
          .send({ title: 'x', body: 'y', userId })
          .expect(404);
      }
    });

    it('giáo viên gửi cho HS lớp khác hoặc PH của HS đó: 404, không tạo thông báo', async () => {
      for (const userId of [student2Id, parent2Id]) {
        const res = await request(server())
          .post('/notifications')
          .set(auth(teacherToken))
          .send({ title: 'Ngoài lớp', body: 'y', userId })
          .expect(404);
        expect(res.body.message).toBe('Không tìm thấy dữ liệu');
      }
      expect(await notifModel.countDocuments({ title: 'Ngoài lớp' })).toBe(0);
    });

    it('studentId không thuộc người nhận bị bỏ qua; đúng con đang học thì giữ', async () => {
      const toStudent = await request(server())
        .post('/notifications')
        .set(auth(teacherToken))
        .send({ title: 'a', body: 'b', userId: studentId, studentId: student2Id })
        .expect(201);
      expect(toStudent.body.studentId).toBeUndefined();

      const toParentOther = await request(server())
        .post('/notifications')
        .set(auth(teacherToken))
        .send({ title: 'a', body: 'b', userId: parentId, studentId: student2Id })
        .expect(201);
      expect(toParentOther.body.studentId).toBeUndefined();

      const toParentOwn = await request(server())
        .post('/notifications')
        .set(auth(teacherToken))
        .send({ title: 'a', body: 'b', userId: parentId, studentId })
        .expect(201);
      expect(toParentOwn.body.studentId).toBe(studentId);
    });

    it('học sinh gửi không userId: BE gán cho chính học sinh, không thành thông báo chung', async () => {
      const before = await notifModel.countDocuments({ userId: null });
      const res = await request(server())
        .post('/notifications')
        .set(auth(studentToken))
        .send({ title: 'Đã thanh toán', body: 'Bạn đã thanh toán thành công' })
        .expect(201);
      expect(res.body.userId).toBe(studentId);
      expect(await notifModel.countDocuments({ userId: null })).toBe(before);
    });

    it('phụ huynh gửi không userId cũng bị gán cho chính họ', async () => {
      const res = await request(server())
        .post('/notifications')
        .set(auth(parentToken))
        .send({ title: 'Đã thanh toán', body: 'OK' })
        .expect(201);
      expect(res.body.userId).toBe(parentId);
    });

    it('học sinh gửi cho chính mình bằng userId được', async () => {
      const res = await request(server())
        .post('/notifications')
        .set(auth(studentToken))
        .send({ title: 'Tự nhắc', body: 'OK', userId: studentId })
        .expect(201);
      expect(res.body.userId).toBe(studentId);
    });

    it('học sinh/phụ huynh gửi cho người khác bị 403', async () => {
      await request(server())
        .post('/notifications')
        .set(auth(studentToken))
        .send({ title: 'x', body: 'y', userId: student2Id })
        .expect(403);
      await request(server())
        .post('/notifications')
        .set(auth(parentToken))
        .send({ title: 'x', body: 'y', userId: adminId })
        .expect(403);
    });
  });

  describe('GET /notifications', () => {
    it('học sinh thấy thông báo của mình và thông báo chung, không thấy của người khác', async () => {
      const other = await seedNotif({
        userId: new mongoose.Types.ObjectId(student2Id),
      });
      const res = await request(server())
        .get('/notifications')
        .set(auth(studentToken))
        .expect(200);
      const ids = (res.body as { _id: string; userId?: string }[]).map(
        (n) => n._id,
      );
      expect(ids).not.toContain(other._id.toString());
      for (const n of res.body as { userId?: string }[]) {
        expect([undefined, null, studentId]).toContain(n.userId);
      }
    });
  });

  describe('PATCH /notifications/:id/read', () => {
    it('chủ thông báo đánh dấu đã đọc được', async () => {
      const own = await seedNotif({
        userId: new mongoose.Types.ObjectId(studentId),
      });
      const res = await request(server())
        .patch(`/notifications/${own._id}/read`)
        .set(auth(studentToken))
        .expect(200);
      expect(res.body.read).toBe(true);
    });

    it('đánh dấu thông báo của người khác trả 404 và không đổi dữ liệu', async () => {
      const other = await seedNotif({
        userId: new mongoose.Types.ObjectId(student2Id),
      });
      await request(server())
        .patch(`/notifications/${other._id}/read`)
        .set(auth(studentToken))
        .expect(404);
      // admin cũng không đánh dấu hộ thông báo riêng của người khác
      await request(server())
        .patch(`/notifications/${other._id}/read`)
        .set(auth(adminToken))
        .expect(404);
      const after = await notifModel.findById(other._id).lean();
      expect(after?.read).toBe(false);
    });

    it('đánh dấu thông báo chung: chỉ người gọi thấy đã đọc, người khác vẫn chưa đọc (BE-18)', async () => {
      const broadcast = await seedNotif({});
      const res = await request(server())
        .patch(`/notifications/${broadcast._id}/read`)
        .set(auth(studentToken))
        .expect(200);
      expect(res.body.read).toBe(true);
      expect(res.body.readBy).toBeUndefined();

      // gọi lại không thêm trùng
      await request(server())
        .patch(`/notifications/${broadcast._id}/read`)
        .set(auth(studentToken))
        .expect(200);
      const after = await notifModel.findById(broadcast._id).lean();
      expect(after?.read).toBe(false); // cờ dùng chung không bị đổi
      expect(after?.readBy?.map(String)).toEqual([studentId]);

      const readOf = async (token: string) => {
        const list = await request(server())
          .get('/notifications')
          .set(auth(token))
          .expect(200);
        const item = (list.body as { _id: string; read: boolean; readBy?: unknown }[]).find(
          (n) => n._id === broadcast._id.toString(),
        );
        expect(item?.readBy).toBeUndefined();
        return item?.read;
      };
      expect(await readOf(studentToken)).toBe(true);
      expect(await readOf(student2Token)).toBe(false);
      expect(await readOf(parentToken)).toBe(false);
    });

    it('id sai định dạng trả 404', async () => {
      await request(server())
        .patch('/notifications/abc/read')
        .set(auth(studentToken))
        .expect(404);
    });
  });

  describe('PATCH /notifications/read-all', () => {
    it('đổi thông báo riêng của người gọi và đánh dấu riêng người gọi đã đọc thông báo chung', async () => {
      const mine = await seedNotif({
        userId: new mongoose.Types.ObjectId(student2Id),
      });
      const others = await seedNotif({
        userId: new mongoose.Types.ObjectId(studentId),
      });
      const broadcast = await seedNotif({});
      await request(server())
        .patch('/notifications/read-all')
        .set(auth(student2Token))
        .expect(200);
      expect((await notifModel.findById(mine._id).lean())?.read).toBe(true);
      expect((await notifModel.findById(others._id).lean())?.read).toBe(false);
      const b = await notifModel.findById(broadcast._id).lean();
      expect(b?.read).toBe(false);
      expect(b?.readBy?.map(String)).toContain(student2Id);
      expect(b?.readBy?.map(String)).not.toContain(studentId);

      // sau read-all, mọi thông báo của student2 đều đã đọc
      const list = await request(server())
        .get('/notifications')
        .set(auth(student2Token))
        .expect(200);
      expect((list.body as { read: boolean }[]).every((n) => n.read)).toBe(true);
    });
  });

  describe('DELETE /notifications/:id', () => {
    it('chủ thông báo xoá được', async () => {
      const own = await seedNotif({
        userId: new mongoose.Types.ObjectId(studentId),
      });
      await request(server())
        .delete(`/notifications/${own._id}`)
        .set(auth(studentToken))
        .expect(200);
      expect(await notifModel.findById(own._id)).toBeNull();
    });

    it('xoá thông báo của người khác trả 404 và vẫn còn', async () => {
      const other = await seedNotif({
        userId: new mongoose.Types.ObjectId(student2Id),
      });
      await request(server())
        .delete(`/notifications/${other._id}`)
        .set(auth(studentToken))
        .expect(404);
      await request(server())
        .delete(`/notifications/${other._id}`)
        .set(auth(adminToken))
        .expect(404);
      expect(await notifModel.findById(other._id)).not.toBeNull();
    });

    it('không phải admin xoá thông báo chung bị 403', async () => {
      const broadcast = await seedNotif({});
      for (const token of [studentToken, parentToken, teacherToken]) {
        await request(server())
          .delete(`/notifications/${broadcast._id}`)
          .set(auth(token))
          .expect(403);
      }
      expect(await notifModel.findById(broadcast._id)).not.toBeNull();
    });

    it('admin xoá thông báo chung được', async () => {
      const broadcast = await seedNotif({});
      await request(server())
        .delete(`/notifications/${broadcast._id}`)
        .set(auth(adminToken))
        .expect(200);
      expect(await notifModel.findById(broadcast._id)).toBeNull();
    });
  });

  describe('DELETE /notifications', () => {
    it('chỉ xoá thông báo riêng của người gọi, giữ thông báo chung và của người khác', async () => {
      const mine = await seedNotif({
        userId: new mongoose.Types.ObjectId(parentId),
      });
      const others = await seedNotif({
        userId: new mongoose.Types.ObjectId(studentId),
      });
      const broadcast = await seedNotif({});
      await request(server())
        .delete('/notifications')
        .set(auth(parentToken))
        .expect(200);
      expect(await notifModel.findById(mine._id)).toBeNull();
      expect(await notifModel.findById(others._id)).not.toBeNull();
      expect(await notifModel.findById(broadcast._id)).not.toBeNull();
    });
  });

  describe('Thời gian thực (notification:new)', () => {
    type Emitted = { room: string; event: string; payload: Record<string, unknown> };
    let emitted: Emitted[];
    let originalServer: unknown;
    let gateway: { server: unknown };

    beforeEach(() => {
      emitted = [];
      gateway = app.get(ChatGateway) as unknown as { server: unknown };
      originalServer = gateway.server;
      gateway.server = {
        to: (room: string) => ({
          emit: (event: string, payload: Record<string, unknown>) =>
            emitted.push({ room, event, payload }),
        }),
      };
    });

    afterEach(() => {
      gateway.server = originalServer;
    });

    it('thông báo riêng phát tới room của người nhận, payload đủ trường', async () => {
      const res = await request(server())
        .post('/notifications')
        .set(auth(adminToken))
        .send({ title: 'RT', body: 'Riêng', type: 'info', userId: studentId })
        .expect(201);
      expect(emitted).toHaveLength(1);
      expect(emitted[0].room).toBe(`user_${studentId}`);
      expect(emitted[0].event).toBe('notification:new');
      expect(emitted[0].payload).toMatchObject({
        _id: res.body._id,
        title: 'RT',
        body: 'Riêng',
        type: 'info',
        userId: studentId,
        read: false,
      });
      expect(typeof emitted[0].payload.createdAt).toBe('string');
    });

    it('thông báo chung phát tới room authenticated với userId null', async () => {
      await request(server())
        .post('/notifications')
        .set(auth(adminToken))
        .send({ title: 'RT chung', body: 'Tất cả' })
        .expect(201);
      expect(emitted).toHaveLength(1);
      expect(emitted[0].room).toBe('authenticated');
      expect(emitted[0].payload.userId).toBeNull();
    });

    it('notify-admin phát tới từng admin', async () => {
      await request(server())
        .post('/notifications/notify-admin')
        .set(auth(studentToken))
        .send({ title: 'Sự cố', body: 'Báo admin' })
        .expect(201);
      expect(emitted.map((e) => e.room)).toEqual([`user_${adminId}`]);
    });

    it('createOnce chỉ phát ở lần tạo thật, lần trùng không phát', async () => {
      const svc = app.get(NotificationsService);
      const dto = { title: 'Một lần', body: 'x', userId: parentId };
      expect(await svc.createOnce(dto, 'rt-test-key')).toBe(true);
      expect(await svc.createOnce(dto, 'rt-test-key')).toBe(false);
      expect(emitted).toHaveLength(1);
      expect(emitted[0].room).toBe(`user_${parentId}`);
    });

    it('lỗi khi phát không làm hỏng việc tạo thông báo', async () => {
      gateway.server = {
        to: () => {
          throw new Error('socket down');
        },
      };
      await request(server())
        .post('/notifications')
        .set(auth(adminToken))
        .send({ title: 'Vẫn lưu', body: 'x', userId: studentId })
        .expect(201);
    });
  });

  it('chưa đăng nhập bị 401', async () => {
    await request(server()).get('/notifications').expect(401);
    await request(server())
      .post('/notifications')
      .send({ title: 'x', body: 'y' })
      .expect(401);
  });
});
