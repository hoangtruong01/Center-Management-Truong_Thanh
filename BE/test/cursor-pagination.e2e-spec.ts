/**
 * NTF-02: thông báo và chat tải theo con trỏ, số thông báo chưa đọc, đọc/xoá tất cả theo con.
 */
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AppValidationPipe } from '../src/common/validation';

const T0 = Date.parse('2026-12-01T00:00:00.000Z');
/** Cứ 3 bản ghi liền nhau thì trùng thời gian. */
const at = (i: number) => new Date(T0 + Math.floor(i / 3) * 1000);

describe('NTF-02: tải theo con trỏ (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const token: Record<string, string> = {};
  const uid: Record<string, string> = {};
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const get = (url: string, who = 'ph') =>
    request(app.getHttpServer())
      .get(url)
      .set('Authorization', `Bearer ${token[who]}`);
  const patch = (url: string, who = 'ph') =>
    request(app.getHttpServer())
      .patch(url)
      .set('Authorization', `Bearer ${token[who]}`);
  const del = (url: string, who = 'ph') =>
    request(app.getHttpServer())
      .delete(url)
      .set('Authorization', `Bearer ${token[who]}`);
  /** Tải hết các trang; trả id theo thứ tự nhận được. */
  const pages = async (url: string, who = 'ph', afterFirst?: () => unknown) => {
    const out: string[][] = [];
    let next: string | null = null;
    do {
      const res: request.Response = await get(
        `${url}${next ? `&before=${next}` : ''}`,
        who,
      ).expect(200);
      out.push(res.body.items.map((n: any) => n._id));
      next = res.body.nextCursor;
      if (out.length === 1) await afterFirst?.();
    } while (next);
    return out;
  };
  /** Ghi thẳng để đặt được createdAt; trả id mới nhất trước, đúng thứ tự API phải trả. */
  const insert = async (
    model: string,
    count: number,
    doc: (i: number) => object,
  ) => {
    const docs = Array.from({ length: count }, (_, i) => ({
      _id: new Types.ObjectId(),
      createdAt: at(i),
      ...doc(i),
    }));
    // Xáo trộn để thứ tự ghi không trùng thứ tự trả về.
    await m(model).collection.insertMany(
      [...docs].sort((a, b) =>
        String(a._id).slice(-1) < String(b._id).slice(-1) ? 1 : -1,
      ),
    );
    return docs.reverse().map((d) => String(d._id));
  };
  const oid = (who: string) => new Types.ObjectId(uid[who]);
  const note = (who: string | null, extra: object = {}) => ({
    title: 'T',
    body: 'B',
    read: false,
    ...(who ? { userId: oid(who) } : {}),
    ...extra,
  });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();
    await m('Notification').init();
    const passwordHash = await bcrypt.hash('Test123!', 4);
    for (const [key, role] of [
      ['ph', 'parent'],
      ['gv', 'teacher'],
      ['be1', 'student'],
      ['be2', 'student'],
    ]) {
      const user = await m('User').create({
        name: key,
        email: `${key}@page.test`,
        role,
        status: 'active',
        passwordHash,
      });
      uid[key] = String(user._id);
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: `${key}@page.test`, password: 'Test123!' });
      token[key] = res.body.accessToken;
    }
  });
  beforeEach(() =>
    Promise.all(
      ['Notification', 'Message'].map((name) => m(name).deleteMany({})),
    ),
  );
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('GET /notifications', () => {
    it('các trang nối lại đủ và đúng thứ tự, không trùng, gồm cả thông báo chung', async () => {
      const mine = await insert('Notification', 25, (i) =>
        note(i % 4 === 0 ? null : 'ph'),
      );
      await insert('Notification', 5, () => note('gv'));
      const got = await pages('/notifications?limit=10');
      expect(got.map((p) => p.length)).toEqual([10, 10, 5]);
      expect(got.flat()).toEqual(mine);
      // Vừa khít trang cuối: không báo còn trang.
      expect(await pages('/notifications?limit=25')).toHaveLength(1);
    });

    it('có thông báo mới trong lúc xem: trang sau không lặp, không sót', async () => {
      const mine = await insert('Notification', 12, () => note('ph'));
      const got = await pages('/notifications?limit=5', 'ph', () =>
        m('Notification').create(note('ph')),
      );
      expect(got.flat()).toEqual(mine);
    });

    it('client cũ không gửi tham số: mảng, 100 bản mới nhất', async () => {
      const mine = await insert('Notification', 103, () => note('ph'));
      const { body } = await get('/notifications').expect(200);
      expect(body.map((n: any) => n._id)).toEqual(mine.slice(0, 100));
      expect(body[0]).toMatchObject({ title: 'T', read: false });
    });

    it('chỉ có before: 30 bản; before là một mốc thời gian: chỉ bản cũ hơn hẳn', async () => {
      const mine = await insert('Notification', 40, () => note('ph'));
      const first = await get('/notifications?limit=1').expect(200);
      const { body } = await get(
        `/notifications?before=${first.body.nextCursor}`,
      ).expect(200);
      expect(body.items.map((n: any) => n._id)).toEqual(mine.slice(1, 31));
      const old = await get(
        `/notifications?limit=100&before=${at(10).toISOString()}`,
      ).expect(200);
      expect(old.body.items.map((n: any) => n._id)).toEqual(mine.slice(-9));
      expect(old.body.nextCursor).toBeNull();
    });

    it('studentId: thông báo của em đó và thông báo không gắn em nào', async () => {
      const mine = await insert('Notification', 12, (i) =>
        note(
          'ph',
          [{ studentId: oid('be1') }, { studentId: oid('be2') }, {}][i % 3],
        ),
      );
      const got = await pages(`/notifications?limit=3&studentId=${uid.be1}`);
      expect(got.flat()).toEqual(mine.filter((_, i) => (11 - i) % 3 !== 1));
    });

    it('tham số sai => 400', async () => {
      const id = String(new Types.ObjectId());
      for (const bad of [
        'limit=0',
        'limit=101',
        'limit=x',
        'limit=1.5',
        'before=x',
        'before=',
        `before=${id}`,
        `before=${at(1).toISOString()}_x`,
        `before=${at(1).toISOString()}_${id}_1`,
        'studentId=x',
      ]) {
        const res = await get(`/notifications?${bad}`);
        expect([bad, res.status, res.body.code]).toEqual([
          bad,
          400,
          'VALIDATION_FAILED',
        ]);
      }
    });

    it('2.000 thông báo: chỉ đọc phần cần lấy', async () => {
      await insert('Notification', 2000, (i) => note(i % 20 ? 'ph' : null));
      const db = m('Notification').db.db!;
      await db.setProfilingLevel('all');
      const first = await get('/notifications?limit=30').expect(200);
      await get(
        `/notifications?limit=30&before=${first.body.nextCursor}`,
      ).expect(200);
      await db.setProfilingLevel('off');
      const reads = await db
        .collection('system.profile')
        .find({ op: 'query', ns: /\.notifications$/ })
        .toArray();
      expect(reads).toHaveLength(2);
      for (const read of reads) {
        expect(read.hasSortStage).toBeFalsy();
        expect(read.docsExamined).toBeLessThan(80);
      }
    });
  });

  describe('GET /notifications/unread-count', () => {
    const count = async (who = 'ph') =>
      (await get('/notifications/unread-count', who).expect(200)).body;

    it('đếm cả thông báo chung, tách theo con, đổi theo khi đã đọc', async () => {
      expect(await count()).toEqual({ count: 0, byStudent: {} });
      await insert('Notification', 130, (i) =>
        note(
          'ph',
          i < 3
            ? { studentId: oid('be1') }
            : i < 5
              ? { studentId: oid('be2'), read: true }
              : {},
        ),
      );
      const [all] = await insert('Notification', 1, () => note(null));
      await insert('Notification', 4, () => note('gv'));
      expect(await count()).toEqual({
        count: 129,
        byStudent: { [uid.be1]: 3 },
      });
      expect((await count('gv')).count).toBe(5);

      await patch(`/notifications/${all}/read`).expect(200);
      expect((await count()).count).toBe(128);
      expect((await count('gv')).count).toBe(5);
      await patch('/notifications/read-all').expect(200);
      expect(await count()).toEqual({ count: 0, byStudent: {} });
    });

    it('bản ghi cũ không có trường read: chưa đọc, "đọc tất cả" thì hết', async () => {
      await insert('Notification', 2, () => ({
        title: 'T',
        body: 'B',
        userId: oid('ph'),
      }));
      expect((await count()).count).toBe(2);
      await patch('/notifications/read-all').expect(200);
      expect((await count()).count).toBe(0);
    });
  });

  describe('PATCH /notifications/read-all, DELETE /notifications theo con', () => {
    /** Mỗi loại 40 bản, nhiều hơn một trang app tải về. */
    const N = 40;
    const seed = async () => {
      const add = (who: string | null, extra?: object) =>
        insert('Notification', N, () => note(who, extra));
      return {
        be1: await add('ph', { studentId: oid('be1') }),
        be2: await add('ph', { studentId: oid('be2') }),
        plain: await add('ph'),
        plainNull: await add('ph', { studentId: null }),
        all: await add(null),
        allBe1: await add(null, { studentId: oid('be1') }),
        allBe2: await add(null, { studentId: oid('be2') }),
        other: await add('gv', { studentId: oid('be1') }),
      };
    };
    type Seed = Awaited<ReturnType<typeof seed>>;
    const ids = (s: Seed, ...keys: (keyof Seed)[]) =>
      keys.flatMap((k) => s[k]).sort();
    const listed = async (query = '', who = 'ph') => {
      const url = `/notifications?limit=100${query}`;
      return (await pages(url, who)).flat().sort();
    };
    const unread = async (who = 'ph') =>
      (await get('/notifications/unread-count', who).expect(200)).body;
    /** Id các bản người này đã đọc. */
    const readIds = async (who = 'ph') =>
      (
        await m('Notification')
          .find({
            $or: [
              { userId: oid(who), read: true },
              { userId: null, readBy: oid(who) },
            ],
          })
          .lean()
      )
        .map((n) => String(n._id))
        .sort();
    const forChild = (who: string) => `studentId=${uid[who]}`;

    it('đọc tất cả của bé 1: đúng tập đang xem, bản của bé 2 vẫn chưa đọc', async () => {
      const s = await seed();
      const seen = await listed(`&${forChild('be1')}`);
      expect(seen).toEqual(
        ids(s, 'be1', 'plain', 'plainNull', 'all', 'allBe1'),
      );
      expect(await unread()).toEqual({
        count: 7 * N,
        byStudent: { [uid.be1]: 2 * N, [uid.be2]: 2 * N },
      });

      await patch(`/notifications/read-all?${forChild('be1')}`).expect(200);
      expect(await readIds()).toEqual(seen);
      expect(await unread()).toEqual({
        count: 2 * N,
        byStudent: { [uid.be2]: 2 * N },
      });
      // Người khác không bị ảnh hưởng, kể cả với thông báo chung.
      expect(await readIds('gv')).toEqual([]);

      await patch(`/notifications/read-all?${forChild('be2')}`).expect(200);
      expect(await unread()).toEqual({ count: 0, byStudent: {} });
    });

    it('xoá tất cả của bé 1: bản của bé 2, thông báo chung và của người khác còn nguyên', async () => {
      const s = await seed();
      await del(`/notifications?${forChild('be1')}`).expect(200);
      expect(await listed()).toEqual(ids(s, 'be2', 'all', 'allBe1', 'allBe2'));
      expect(await listed(`&${forChild('be1')}`)).toEqual(
        ids(s, 'all', 'allBe1'),
      );
      expect(await listed('', 'gv')).toEqual(
        ids(s, 'other', 'all', 'allBe1', 'allBe2'),
      );
      expect(await unread()).toEqual({
        count: 4 * N,
        byStudent: { [uid.be1]: N, [uid.be2]: 2 * N },
      });
    });

    it('không gửi studentId: vẫn đọc và xoá của mọi con như trước', async () => {
      const s = await seed();
      await patch('/notifications/read-all').expect(200);
      expect(await unread()).toEqual({ count: 0, byStudent: {} });
      await del('/notifications').expect(200);
      expect(await listed()).toEqual(ids(s, 'all', 'allBe1', 'allBe2'));
      expect(await listed('', 'gv')).toHaveLength(4 * N);
    });

    it('studentId sai dạng => 400, không đổi gì', async () => {
      await seed();
      for (const bad of ['x', '', `${uid.be1}&studentId=${uid.be2}`]) {
        for (const res of [
          await get(`/notifications?studentId=${bad}`),
          await patch(`/notifications/read-all?studentId=${bad}`),
          await del(`/notifications?studentId=${bad}`),
        ]) {
          expect([bad, res.status, res.body.code]).toEqual([
            bad,
            400,
            'VALIDATION_FAILED',
          ]);
        }
      }
      expect(await readIds()).toEqual([]);
      expect(await listed()).toHaveLength(7 * N);
    });

    it('studentId không phải con: như GET, chỉ gồm các bản không gắn em nào', async () => {
      const s = await seed();
      const stranger = `studentId=${String(new Types.ObjectId())}`;
      const seen = await listed(`&${stranger}`);
      expect(seen).toEqual(ids(s, 'plain', 'plainNull', 'all'));
      await patch(`/notifications/read-all?${stranger}`).expect(200);
      expect(await readIds()).toEqual(seen);
      await del(`/notifications?${stranger}`).expect(200);
      expect(await listed()).toEqual(
        ids(s, 'be1', 'be2', 'all', 'allBe1', 'allBe2'),
      );
    });
  });

  describe('GET /chat/messages', () => {
    const message = (from: string, to: string) => ({
      senderId: oid(from),
      receiverId: oid(to),
      content: 'x',
      isRead: false,
    });

    it('trang đầu là các tin mới nhất, trong trang xếp cũ trước; nối lại đủ, không trùng', async () => {
      const ours = await insert('Message', 25, (i) =>
        i % 2 ? message('ph', 'gv') : message('gv', 'ph'),
      );
      await insert('Message', 5, () => message('be1', 'gv'));
      await insert('Message', 5, () => message('ph', 'be1'));
      const got = await pages(`/chat/messages?with=${uid.gv}&limit=10`);
      expect(got.map((p) => p.length)).toEqual([10, 10, 5]);
      expect(got.reverse().flat()).toEqual([...ours].reverse());
      // Bên kia thấy cùng hội thoại.
      expect(
        (await pages(`/chat/messages?with=${uid.ph}&limit=25`, 'gv'))[0],
      ).toEqual([...ours].reverse());
    });

    it('client cũ không gửi limit: mảng 100 tin mới nhất, cũ trước', async () => {
      const ours = await insert('Message', 104, () => message('gv', 'ph'));
      const { body } = await get(`/chat/messages?with=${uid.gv}`).expect(200);
      expect(body.map((x: any) => x._id)).toEqual(ours.slice(0, 100).reverse());
      expect(body[0].senderId).toEqual({
        _id: uid.gv,
        name: 'gv',
        role: 'teacher',
      });
    });

    it('thiếu with => 400 CHAT_WITH_REQUIRED; with sai => 404; con trỏ sai => 400', async () => {
      for (const url of ['', '?limit=10', '?with=']) {
        const res = await get(`/chat/messages${url}`);
        expect([res.status, res.body.code]).toEqual([
          400,
          'CHAT_WITH_REQUIRED',
        ]);
      }
      await get('/chat/messages?with=abc').expect(404);
      await get(`/chat/messages?with=${uid.gv}&before=x`).expect(400);
    });
  });
});
