import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import {
  ClassEntity,
  ClassDocument,
} from '../src/classes/schemas/class.schema';
import { ChatGateway } from '../src/chat/chat.gateway';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * BE-02 module chat (G5a-1, G5a-4, G5a-5, G5a-7, G5a-V1, quyết định d).
 * Lớp 1: GV A; HS 1, HS 2, HS 4 (HS 4 lưu id dạng chuỗi cũ). Lớp 2: GV B; HS 3.
 * PH 1: con HS 1 (childrenIds). PH 2: con HS 2 (childEmail). PH 3: con HS 3.
 * HS 5 bị khoá. 2 admin.
 *
 * Gateway được test bằng socket giả gọi thẳng handler (BE chưa có socket.io-client).
 */
describe('Chat access (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let users: Model<UserDocument>;
  let gateway: ChatGateway;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const PASSWORD = 'Test123!';
  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const oid = (k: string) => new Types.ObjectId(ids[k]);
  const send = (who: string, receiver: string, content = 'Xin chào') =>
    http()
      .post('/chat/messages')
      .set(as(who))
      .send({ receiverId: ids[receiver] ?? receiver, content });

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

    users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const classes = app.get<Model<ClassDocument>>(
      getModelToken(ClassEntity.name),
    );
    gateway = app.get(ChatGateway);

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (
      key: string,
      role: UserRole,
      extra: Record<string, unknown> = {},
    ) => ({
      name: key,
      email: `${key}@chat-acc.com`,
      passwordHash,
      role,
      status: UserStatus.Active,
      ...extra,
    });
    const created = await users.create([
      mk('admin', UserRole.Admin),
      mk('admin2', UserRole.Admin),
      mk('teacherA', UserRole.Teacher),
      mk('teacherB', UserRole.Teacher),
      mk('s1', UserRole.Student),
      mk('s2', UserRole.Student),
      mk('s3', UserRole.Student),
      mk('s4', UserRole.Student),
      mk('s5', UserRole.Student, { status: UserStatus.Locked }),
    ]);
    for (const u of created) ids[u.name] = u._id.toString();
    const parents = await users.create([
      mk('parent1', UserRole.Parent, { childrenIds: [ids.s1] }),
      mk('parent2', UserRole.Parent, { childEmail: 's2@chat-acc.com' }),
      mk('parent3', UserRole.Parent, { childrenIds: [ids.s3] }),
    ]);
    for (const u of parents) ids[u.name] = u._id.toString();

    // studentIds trộn ObjectId và chuỗi (dữ liệu cũ): ghi thẳng để mongoose không ép kiểu.
    await classes.collection.insertMany([
      {
        name: 'Lớp 1',
        teacherId: oid('teacherA'),
        studentIds: [oid('s1'), oid('s2'), ids.s4],
      },
      { name: 'Lớp 2', teacherId: oid('teacherB'), studentIds: [oid('s3')] },
    ]);

    for (const key of Object.keys(ids).filter((k) => k !== 's5')) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@chat-acc.com`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
    // Tài khoản bị khoá không đăng nhập được: tự ký token để thử kết nối socket.
    tokens.s5 = app.get(JwtService).sign({ sub: ids.s5 });
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('GET /chat/available-users (G5a-1)', () => {
    const contacts = async (who: string) => {
      const res = await http()
        .get('/chat/available-users')
        .set(as(who))
        .expect(200);
      for (const u of res.body as Record<string, unknown>[]) {
        expect(Object.keys(u).sort()).toEqual(['_id', 'name', 'role']);
      }
      return (res.body as { name: string }[]).map((u) => u.name).sort();
    };

    it('GV: HS lớp mình (kể cả id chuỗi cũ) + PH của các em (childrenIds, childEmail)', async () => {
      expect(await contacts('teacherA')).toEqual([
        'parent1',
        'parent2',
        's1',
        's2',
        's4',
      ]);
      expect(await contacts('teacherB')).toEqual(['parent3', 's3']);
    });

    it('HS, PH: GV lớp mình / lớp của con; admin: []', async () => {
      expect(await contacts('s1')).toEqual(['teacherA']);
      expect(await contacts('s4')).toEqual(['teacherA']);
      expect(await contacts('parent1')).toEqual(['teacherA']);
      expect(await contacts('parent2')).toEqual(['teacherA']);
      expect(await contacts('parent3')).toEqual(['teacherB']);
      expect(await contacts('admin')).toEqual([]);
    });
  });

  describe('POST /chat/messages (G5a-4, G5a-V1)', () => {
    it('Trong danh bạ: 201', async () => {
      const res = await send('s1', 'teacherA').expect(201);
      expect(res.body.senderId).toBe(ids.s1);
      await send('teacherA', 'parent2').expect(201);
      await send('parent1', 'teacherA').expect(201);
    });

    it('Ngoài danh bạ, chính mình, id không tồn tại => 404', async () => {
      await send('s1', 'teacherB').expect(404);
      await send('s1', 's2').expect(404);
      await send('s1', 's1').expect(404);
      await send('parent1', 'teacherB').expect(404);
      await send('teacherA', 's3').expect(404);
      await send('teacherA', 'parent3').expect(404);
      await send('admin', new Types.ObjectId().toString()).expect(404);
    });

    it('Admin nhắn được mọi người; mọi người trả lời được admin', async () => {
      await send('admin', 's3').expect(201);
      await send('s3', 'admin').expect(201);
      await send('parent3', 'admin2').expect(201);
    });

    it('Dữ liệu sai => 400', async () => {
      await send('s1', 'abc').expect(400);
      await send('s1', 'teacherA', '   ').expect(400);
      await send('s1', 'teacherA', 'x'.repeat(2001)).expect(400);
      await http()
        .post('/chat/messages')
        .set(as('s1'))
        .send({ receiverId: ids.teacherA, content: 'a', senderId: ids.s2 })
        .expect(400);
    });
  });

  describe('Đọc tin nhắn', () => {
    it('GET /chat/messages: with sai => 404; chỉ tin của mình', async () => {
      await http().get('/chat/messages?with=abc').set(as('s1')).expect(404);
      const res = await http()
        .get(`/chat/messages?with=${ids.teacherA}`)
        .set(as('s1'))
        .expect(200);
      for (const m of res.body) {
        expect([m.senderId._id, m.receiverId._id]).toContain(ids.s1);
      }
      const other = await http()
        .get(`/chat/messages?with=${ids.teacherA}`)
        .set(as('s2'))
        .expect(200);
      expect(other.body).toEqual([]);
    });

    it('GET /chat/conversations: người kia chỉ có _id, name, role', async () => {
      const res = await http()
        .get('/chat/conversations')
        .set(as('teacherA'))
        .expect(200);
      expect(res.body.length).toBeGreaterThan(0);
      for (const c of res.body) {
        expect(Object.keys(c.otherUser).sort()).toEqual([
          '_id',
          'name',
          'role',
        ]);
      }
    });

    it('POST /chat/mark-as-read: id sai => 400; đúng => 201', async () => {
      await http()
        .post('/chat/mark-as-read')
        .set(as('teacherA'))
        .send({ otherUserId: 'abc' })
        .expect(400);
      await http()
        .post('/chat/mark-as-read')
        .set(as('teacherA'))
        .send({})
        .expect(400);
      await http()
        .post('/chat/mark-as-read')
        .set(as('teacherA'))
        .send({ otherUserId: ids.s1 })
        .expect(201);
    });
  });

  describe('WebSocket gateway (G5a-4, G5a-5, G5a-7, quyết định d)', () => {
    type Emitted = {
      rooms: string[];
      event: string;
      payload: Record<string, unknown>;
    };
    let emitted: Emitted[] = [];
    let realServer: ChatGateway['server'];
    let n = 0;

    type FakeSocket = {
      id: string;
      data: Record<string, unknown>;
      handshake: {
        auth: Record<string, unknown>;
        headers: Record<string, string>;
      };
      join: jest.Mock;
      leave: jest.Mock;
      disconnect: jest.Mock;
      emit: jest.Mock;
    };
    const fakeSocket = (token?: string): FakeSocket => ({
      id: `sock-${++n}`,
      data: {},
      handshake: { auth: token ? { token } : {}, headers: {} },
      join: jest.fn(async () => undefined),
      leave: jest.fn(async () => undefined),
      disconnect: jest.fn(),
      emit: jest.fn(),
    });
    const connect = async (who: string) => {
      const s = fakeSocket(tokens[who]);
      await gateway.handleConnection(s as never);
      return s;
    };
    const ofEvent = (event: string) => emitted.filter((e) => e.event === event);
    const room = (k: string) => `user_${ids[k]}`;

    beforeAll(() => {
      realServer = gateway.server;
      gateway.server = {
        to: (rooms: string | string[]) => ({
          emit: (event: string, payload: Record<string, unknown>) => {
            emitted.push({
              rooms: ([] as string[]).concat(rooms),
              event,
              payload,
            });
            return true;
          },
        }),
      } as never;
    });
    afterAll(() => {
      gateway.server = realServer;
    });
    beforeEach(() => {
      emitted = [];
    });

    it('Không token, token sai, tài khoản bị khoá => ngắt kết nối', async () => {
      for (const s of [
        fakeSocket(),
        fakeSocket('abc.def.ghi'),
        fakeSocket(tokens.s5),
      ]) {
        await gateway.handleConnection(s as never);
        expect(s.disconnect).toHaveBeenCalled();
        expect(s.join).not.toHaveBeenCalled();
      }
    });

    it('Online/offline chỉ gửi tới danh bạ; nhiều tab chỉ báo 1 lần', async () => {
      const a1 = await connect('teacherA');
      expect(a1.join).toHaveBeenCalledWith(room('teacherA'));
      expect(a1.join).toHaveBeenCalledWith('authenticated');
      const online = ofEvent('userOnline');
      expect(online).toHaveLength(1);
      expect(online[0].rooms.sort()).toEqual(
        ['parent1', 'parent2', 's1', 's2', 's4'].map(room).sort(),
      );
      expect(online[0].payload).toEqual({
        userId: ids.teacherA,
        name: 'teacherA',
      });

      const a2 = await connect('teacherA');
      expect(ofEvent('userOnline')).toHaveLength(1);
      await gateway.handleDisconnect(a1 as never);
      expect(ofEvent('userOffline')).toHaveLength(0);
      await gateway.handleDisconnect(a2 as never);
      const offline = ofEvent('userOffline');
      expect(offline).toHaveLength(1);
      expect(offline[0].rooms).not.toContain(room('s3'));
      expect(offline[0].rooms).not.toContain(room('teacherB'));
    });

    it('Socket vừa kết nối nhận danh bạ đang online (userOnline), không gồm người ngoài danh bạ', async () => {
      const s1 = await connect('s1');
      const s3 = await connect('s3');
      const p1 = await connect('parent1');
      const a = await connect('teacherA');
      const received = a.emit.mock.calls
        .filter(([event]) => event === 'userOnline')
        .map(([, payload]) => payload as { userId: string; name: string });
      expect(received.map((p) => p.name).sort()).toEqual(['parent1', 's1']);
      expect(received.find((p) => p.name === 's1')?.userId).toBe(ids.s1);

      // Tab thứ 2 cũng nhận danh sách; người kia đã offline thì không còn trong danh sách.
      await gateway.handleDisconnect(p1 as never);
      const a2 = await connect('teacherA');
      const received2 = a2.emit.mock.calls
        .filter(([event]) => event === 'userOnline')
        .map(([, payload]) => (payload as { name: string }).name);
      expect(received2).toEqual(['s1']);

      for (const s of [s1, s3, a, a2])
        await gateway.handleDisconnect(s as never);
    });

    it('Admin online: chỉ báo cho admin khác', async () => {
      const s = await connect('admin');
      expect(ofEvent('userOnline')[0].rooms).toEqual([room('admin2')]);
      await gateway.handleDisconnect(s as never);
    });

    it('sendMessage: trong danh bạ thì gửi; ngoài danh bạ / dữ liệu sai thì báo lỗi, không phát', async () => {
      const s = await connect('s1');
      emitted = [];
      const ok = await gateway.handleMessage(
        { receiverId: ids.teacherA, content: 'Em chào thầy' },
        s as never,
      );
      expect(ok).toEqual({ success: true });
      expect(ofEvent('newMessage')[0].rooms).toEqual([room('teacherA')]);
      expect(s.emit).toHaveBeenCalledWith('messageSent', expect.anything());

      emitted = [];
      const bad = [
        { receiverId: ids.teacherB, content: 'x' },
        { receiverId: ids.s2, content: 'x' },
      ];
      for (const data of bad) {
        expect(await gateway.handleMessage(data, s as never)).toEqual(
          expect.objectContaining({ code: 'CHAT_RECEIVER_NOT_FOUND' }),
        );
      }
      const invalid = [
        { receiverId: 'abc', content: 'x' },
        { receiverId: ids.teacherA, content: '' },
        { receiverId: ids.teacherA, content: 'x'.repeat(2001) },
        { receiverId: ids.teacherA, content: 'x', senderId: ids.s2 },
        'chuỗi',
        null,
      ];
      for (const data of invalid) {
        expect(await gateway.handleMessage(data, s as never)).toEqual(
          expect.objectContaining({ code: 'CHAT_INVALID_PAYLOAD' }),
        );
      }
      expect(ofEvent('newMessage')).toHaveLength(0);
      await gateway.handleDisconnect(s as never);
    });

    it('POST /chat/messages (socket rớt, gửi qua HTTP): phát newMessage cho người nhận, messageSent cho người gửi, cùng payload nhánh socket', async () => {
      // Payload mẫu của nhánh socket để so dạng.
      const s = await connect('s1');
      emitted = [];
      await gateway.handleMessage(
        { receiverId: ids.teacherA, content: 'Qua socket' },
        s as never,
      );
      const socketBody = ofEvent('newMessage')[0].payload;
      await gateway.handleDisconnect(s as never);

      emitted = [];
      const res = await send('s1', 'teacherA', 'Qua HTTP').expect(201);
      // Phản hồi HTTP giữ nguyên: senderId/receiverId là id, không bị populate.
      expect(res.body.senderId).toBe(ids.s1);
      expect(res.body.receiverId).toBe(ids.teacherA);

      const toReceiver = ofEvent('newMessage');
      const toSender = ofEvent('messageSent');
      expect(toReceiver).toHaveLength(1);
      expect(toSender).toHaveLength(1);
      expect(toReceiver[0].rooms).toEqual([room('teacherA')]);
      expect(toSender[0].rooms).toEqual([room('s1')]);

      const body = toReceiver[0].payload;
      expect(toSender[0].payload).toBe(body);
      expect(Object.keys(body).sort()).toEqual(Object.keys(socketBody).sort());
      expect(String(body._id)).toBe(res.body._id);
      expect(body.content).toBe('Qua HTTP');
      const plain = JSON.parse(JSON.stringify(body)) as Record<
        string,
        Record<string, string>
      >;
      expect(plain.senderId).toEqual({
        _id: ids.s1,
        name: 's1',
        role: 'student',
      });
      expect(plain.receiverId).toEqual({
        _id: ids.teacherA,
        name: 'teacherA',
        role: 'teacher',
      });

      // Gửi lỗi (ngoài danh bạ / dữ liệu sai) thì không phát gì.
      emitted = [];
      await send('s1', 'teacherB').expect(404);
      await send('s1', 'teacherA', '   ').expect(400);
      expect(emitted).toHaveLength(0);
    });

    it('typing: chỉ tới người trong danh bạ', async () => {
      const s = await connect('s1');
      emitted = [];
      expect(
        await gateway.handleTyping(
          { receiverId: ids.teacherA, isTyping: true },
          s as never,
        ),
      ).toEqual({ success: true });
      expect(ofEvent('userTyping')[0].rooms).toEqual([room('teacherA')]);
      emitted = [];
      expect(
        await gateway.handleTyping(
          { receiverId: ids.s3, isTyping: true },
          s as never,
        ),
      ).toEqual(expect.objectContaining({ code: 'CHAT_RECEIVER_NOT_FOUND' }));
      expect(
        await gateway.handleTyping(
          { receiverId: ids.teacherA, isTyping: 'yes' },
          s as never,
        ),
      ).toEqual(expect.objectContaining({ code: 'CHAT_INVALID_PAYLOAD' }));
      expect(ofEvent('userTyping')).toHaveLength(0);
      await gateway.handleDisconnect(s as never);
    });

    it('joinConversation: phòng luôn chứa id của chính mình; id sai => lỗi', async () => {
      const s = await connect('s1');
      const res = (await gateway.handleJoinConversation(
        { otherUserId: ids.teacherA },
        s as never,
      )) as unknown as {
        room: string;
      };
      expect(res.room).toContain(ids.s1);
      expect(
        await gateway.handleJoinConversation(
          { otherUserId: 'abc' },
          s as never,
        ),
      ).toEqual(expect.objectContaining({ code: 'CHAT_INVALID_PAYLOAD' }));
      await gateway.handleDisconnect(s as never);
    });

    it('Giới hạn tốc độ: quá 20 tin / 10 giây => CHAT_RATE_LIMITED', async () => {
      const s = await connect('teacherA');
      const results: unknown[] = [];
      for (let i = 0; i < 21; i++) {
        results.push(
          await gateway.handleMessage(
            { receiverId: ids.s1, content: `tin ${i}` },
            s as never,
          ),
        );
      }
      expect(
        results.slice(0, 20).every((r) => (r as { success?: boolean }).success),
      ).toBe(true);
      expect(results[20]).toEqual(
        expect.objectContaining({ code: 'CHAT_RATE_LIMITED' }),
      );
      await gateway.handleDisconnect(s as never);
    });

    it('Token hết hạn hoặc tài khoản bị khoá giữa phiên => ngắt, không gửi được', async () => {
      const s = await connect('s2');
      (s.data.session as { expiresAt: number }).expiresAt = Date.now() - 1;
      expect(
        await gateway.handleMessage(
          { receiverId: ids.teacherA, content: 'x' },
          s as never,
        ),
      ).toEqual(expect.objectContaining({ code: 'CHAT_UNAUTHORIZED' }));
      expect(s.disconnect).toHaveBeenCalled();

      const s2 = await connect('s2');
      await users.updateOne({ _id: oid('s2') }, { status: UserStatus.Locked });
      expect(
        await gateway.handleMessage(
          { receiverId: ids.teacherA, content: 'x' },
          s2 as never,
        ),
      ).toEqual(expect.objectContaining({ code: 'CHAT_UNAUTHORIZED' }));
      expect(s2.disconnect).toHaveBeenCalled();
      await users.updateOne({ _id: oid('s2') }, { status: UserStatus.Active });
    });
  });
});
