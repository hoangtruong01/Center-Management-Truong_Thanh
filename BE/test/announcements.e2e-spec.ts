/** NTF-20: admin gửi, xem lịch sử, thu hồi thông báo từ trung tâm. */
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AppValidationPipe } from '../src/common/validation';
import { NotificationsService } from '../src/notifications/notifications.service';
import { PushService } from '../src/push/push.service';

type Json = any;
const PATH = '/admin/announcements';
const ALL = ['teacher', 'student', 'parent'];

describe('NTF-20: thông báo từ trung tâm (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  const id: Record<string, string> = {};
  let q1: string;
  let q2: string;
  let toan: string;

  const m = (name: string) => app.get<Model<any>>(getModelToken(name));
  const send = async (
    who: string,
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
  ): Promise<{ status: number; body: Json }> => {
    const agent = request(app.getHttpServer());
    const key = jwt.sign({ sub: id[who] }, 'test-secret', { expiresIn: '1h' });
    return agent[method](path).auth(key, { type: 'bearer' }).send(body);
  };
  const draft = (extra: object = {}) => ({
    requestId: randomUUID(),
    title: 'Nghỉ Tết',
    body: 'Trung tâm nghỉ từ 04/02.\nHọc lại 15/02.',
    roles: ALL,
    scope: 'all',
    ...extra,
  });
  const publish = (extra: object = {}) =>
    send('admin', 'post', PATH, draft(extra));
  /** Tên những người đang có thông báo, xếp theo bảng chữ cái; có ai trùng thì hiện hai lần. */
  const holders = async (announcementId: string): Promise<string[]> => {
    const names = Object.fromEntries(
      Object.entries(id).map(([k, v]) => [v, k]),
    );
    const rows = await m('Notification')
      .find({ announcementId })
      .lean<Json[]>();
    return rows.map((r) => names[String(r.userId)]).sort();
  };
  const details = async (announcementId: string): Promise<Json> =>
    (await send('admin', 'get', `${PATH}/${announcementId}`)).body;
  const inbox = async (who: string): Promise<Json[]> =>
    (await send(who, 'get', '/notifications')).body;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.DISABLE_CRON = 'true';
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();
    await m('Notification').init();
    [q1, q2] = (
      await m('Branch').create([
        { name: 'Cơ sở 1', address: 'A' },
        { name: 'Cơ sở 2', address: 'B' },
      ])
    ).map((b: Json) => String(b._id));
    const people: Array<[string, string, object?]> = [
      ['admin', 'admin'],
      ['gv', 'teacher', { branchId: q1 }],
      ['gvQ2', 'teacher', { branchId: q2 }],
      ['an', 'student', { branchId: q1 }],
      ['binh', 'student', { branchId: q1 }],
      // Hồ sơ ở cơ sở 2 nhưng học lớp của cơ sở 1.
      ['chi', 'student', { branchId: q2 }],
      ['dung', 'student', { branchId: q2 }],
      ['khoa', 'student', { branchId: q1, status: 'locked' }],
      ['cho', 'student', { branchId: q1, status: 'pending' }],
      ['cu', 'student', { branchId: q1, archivedAt: new Date() }],
    ];
    const add = async (name: string, role: string, extra: object = {}) => {
      const user = await m('User').create({
        name,
        email: `${name.toLowerCase()}@ntf20.test`,
        role,
        status: 'active',
        passwordHash: 'x',
        ...extra,
      });
      id[name] = String(user._id);
    };
    for (const [name, role, extra] of people) await add(name, role, extra);
    await add('phHaiCon', 'parent', { childrenIds: [id.an, id.binh] });
    await add('phChi', 'parent', { childEmail: 'chi@ntf20.test' });
    await add('phDung', 'parent', { childrenIds: [id.dung] });
    await add('phCu', 'parent', { childrenIds: [id.cu] });
    await add('phKhoa', 'parent', { childrenIds: [id.an], status: 'locked' });
    const classes = await m('ClassEntity').create([
      {
        name: 'Toán',
        status: 'active',
        branchId: q1,
        teacherId: id.gvQ2,
        studentIds: [id.an, id.binh, id.chi, id.khoa, id.cu],
      },
      // Lớp đã đóng ở cơ sở 1: không kéo người của nó vào cơ sở 1.
      {
        name: 'Lớp cũ',
        status: 'completed',
        branchId: q1,
        studentIds: [id.dung],
      },
    ]);
    toan = String(classes[0]._id);
  }, 60000);
  beforeEach(() =>
    Promise.all(
      ['Announcement', 'Notification'].map((n) => m(n).deleteMany({})),
    ),
  );
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  describe('ai nhận', () => {
    const WHO = {
      all: [
        'an',
        'binh',
        'chi',
        'dung',
        'gv',
        'gvQ2',
        'phChi',
        'phCu',
        'phDung',
        'phHaiCon',
      ],
      q1: ['an', 'binh', 'chi', 'gv', 'gvQ2', 'phChi', 'phHaiCon'],
      toan: ['an', 'binh', 'chi', 'gvQ2', 'phChi', 'phHaiCon'],
    };
    const count = (names: string[]) => {
      const parents = names.filter((n) => n.startsWith('ph')).length;
      const teachers = names.filter((n) => n.startsWith('gv')).length;
      return {
        total: names.length,
        teachers,
        students: names.length - parents - teachers,
        parents,
      };
    };

    it('mọi người, theo cơ sở, theo lớp: audience khớp với người nhận thật, mỗi người một thông báo', async () => {
      for (const [target, names] of [
        [{ scope: 'all' }, WHO.all],
        [{ scope: 'branch', branchId: q1 }, WHO.q1],
        [{ scope: 'class', classId: toan }, WHO.toan],
      ] as Array<[Record<string, string>, string[]]>) {
        const query = new URLSearchParams({
          roles: ALL.join(','),
          branchId: '',
          classId: '',
          ...target,
        });
        const audience = await send(
          'admin',
          'get',
          `${PATH}/audience?${query}`,
        );
        expect(audience.body).toEqual(count(names));
        const res = await publish(target);
        expect(res.status).toBe(201);
        expect(res.body.recipientCount).toBe(names.length);
        expect(await holders(res.body.id)).toEqual(names);
      }
    });

    it('tất cả và cơ sở: bỏ em đã nghỉ học, đã hoàn thành và phụ huynh chỉ có các em đó; bảo lưu vẫn nhận', async () => {
      const users = m('User');
      const own = Object.keys(id);
      const add = async (name: string, role: string, extra: object) => {
        const user = await users.create({
          name,
          email: `${name.toLowerCase()}@ntf20.test`,
          role,
          status: 'active',
          passwordHash: 'x',
          ...extra,
        });
        id[name] = String(user._id);
      };
      for (const [name, learningStatus] of [
        ['nghi', 'left'],
        ['xong', 'graduated'],
        ['baoLuu', 'paused'],
      ]) {
        await add(name, 'student', { branchId: q1, learningStatus });
      }
      await add('phNghi', 'parent', { childrenIds: [id.nghi, id.xong] });
      await add('phXong', 'parent', { childEmail: 'xong@ntf20.test' });
      await add('phBaoLuu', 'parent', { childrenIds: [id.nghi, id.baoLuu] });
      await add('phChuaGan', 'parent', {});
      const added = Object.keys(id).filter((n) => !own.includes(n));
      const cls = await m('ClassEntity').create({
        name: 'Văn',
        status: 'active',
        branchId: q1,
        studentIds: [id.nghi],
      });
      try {
        for (const [target, names] of [
          [{ scope: 'all' }, ['baoLuu', 'phBaoLuu', 'phChuaGan']],
          [{ scope: 'branch', branchId: q1 }, ['baoLuu', 'phBaoLuu']],
          // Theo lớp: danh sách lớp là người đang học, không xét trạng thái.
          [
            { scope: 'class', classId: String(cls._id) },
            ['nghi', 'phBaoLuu', 'phNghi'],
          ],
        ] as Array<[Record<string, string>, string[]]>) {
          const query = new URLSearchParams({ roles: ALL.join(), ...target });
          const audience = await send(
            'admin',
            'get',
            `${PATH}/audience?${query}`,
          );
          const res = await publish(target);
          expect(audience.body.total).toBe(res.body.recipientCount);
          const got = await holders(res.body.id);
          expect(got).toHaveLength(res.body.recipientCount);
          expect(got.filter((n) => added.includes(n))).toEqual(names);
        }
      } finally {
        await users.deleteMany({ _id: { $in: added.map((n) => id[n]) } });
        await cls.deleteOne();
        for (const n of added) delete id[n];
      }
    });

    it('chỉ gửi nhóm đã chọn', async () => {
      const target = { scope: 'class', classId: toan };
      const parents = await publish({ ...target, roles: ['parent'] });
      expect(await holders(parents.body.id)).toEqual(['phChi', 'phHaiCon']);
      const staff = await publish({ ...target, roles: ['teacher', 'student'] });
      expect(await holders(staff.body.id)).toEqual([
        'an',
        'binh',
        'chi',
        'gvQ2',
      ]);
    });

    it('không có ai nhận: 400 NO_RECIPIENTS, không lưu gì', async () => {
      const empty = await m('Branch').create({ name: 'Mới', address: 'C' });
      const target = { scope: 'branch', branchId: String(empty._id) };
      const res = await publish(target);
      expect(res).toMatchObject({
        status: 400,
        body: { code: 'NO_RECIPIENTS' },
      });
      expect(await m('Announcement').countDocuments()).toBe(0);
      const query = new URLSearchParams({ roles: 'parent', ...target });
      expect(
        (await send('admin', 'get', `${PATH}/audience?${query}`)).body,
      ).toEqual({
        total: 0,
        teachers: 0,
        students: 0,
        parents: 0,
      });
    });
  });

  it('nội dung trả về và thông báo người nhận thấy', async () => {
    const body = 'Dòng 1\r\n\r\nDòng 2  ';
    const res = await publish({
      title: ' Nghỉ Tết ',
      body,
      scope: 'class',
      classId: toan,
      branchId: q1,
    });
    expect(res.body).toEqual({
      id: expect.any(String),
      title: 'Nghỉ Tết',
      body: 'Dòng 1\n\nDòng 2',
      roles: ALL,
      scope: 'class',
      branch: null,
      class: { id: toan, name: 'Toán' },
      sentAt: expect.any(String),
      sentBy: { id: id.admin, name: 'admin' },
      recipientCount: 6,
      readCount: 0,
      recalledAt: null,
    });
    expect(await details(res.body.id)).toEqual(res.body);
    const [note] = await inbox('phHaiCon');
    expect(note).toMatchObject({
      type: 'announcement',
      announcementId: res.body.id,
      title: 'Nghỉ Tết',
      body: 'Dòng 1\n\nDòng 2',
      read: false,
    });
    // Không gắn với con nào nên hiện dù phụ huynh đang xem con nào.
    expect(note).not.toHaveProperty('studentId');
    const perChild = await send(
      'phHaiCon',
      'get',
      `/notifications?studentId=${id.an}`,
    );
    expect(perChild.body).toHaveLength(1);
  });

  it('push có type announcement và mã thông báo riêng của người nhận', async () => {
    const enqueue = jest.spyOn(app.get(PushService), 'enqueue');
    await publish({ scope: 'class', classId: toan });
    const docs = enqueue.mock.calls.flatMap(([list]) => list as Json[]);
    expect(docs).toHaveLength(6);
    const own = (await inbox('an'))[0];
    const pushed = docs.find((d) => String(d.userId) === id.an);
    const message = (app.get(PushService) as Json).toMessage(pushed, 'token');
    expect(message).toMatchObject({
      title: 'Nghỉ Tết',
      data: { type: 'announcement', notificationId: own._id },
    });
  });

  describe('gửi lại cùng requestId', () => {
    it('bấm nhiều lần, cùng lúc hoặc sau đó: một thông báo; đã xoá thì không nhận lại', async () => {
      const dto = draft({ scope: 'class', classId: toan });
      const all = await Promise.all(
        [1, 2, 3, 4].map(() => send('admin', 'post', PATH, dto)),
      );
      expect(all.map((r) => r.status)).toEqual([201, 201, 201, 201]);
      expect(new Set(all.map((r) => r.body.id)).size).toBe(1);
      expect(await m('Announcement').countDocuments()).toBe(1);
      expect(await holders(all[0].body.id)).toHaveLength(6);

      await send('an', 'delete', '/notifications');
      const again = await send('admin', 'post', PATH, {
        ...dto,
        requestId: dto.requestId.toUpperCase(),
      });
      expect(again.body.id).toBe(all[0].body.id);
      expect(await inbox('an')).toEqual([]);
    });

    it('dừng giữa chừng: gửi lại bù đủ người còn thiếu, không trùng, kể cả khi danh sách lớp đã đổi', async () => {
      const service = app.get(NotificationsService);
      const write = service.createManyOnce.bind(service);
      jest
        .spyOn(service, 'createManyOnce')
        .mockImplementationOnce(async (items) => {
          await write(items.slice(0, 2));
          throw new Error('mất kết nối');
        });
      const dto = draft({ scope: 'class', classId: toan });
      expect((await send('admin', 'post', PATH, dto)).status).toBe(500);
      expect(await m('Notification').countDocuments()).toBe(2);
      const cls = m('ClassEntity');
      const { studentIds } = await cls.findById(toan).lean<Json>();
      await cls.updateOne({ _id: toan }, { studentIds: [] });
      const res = await send('admin', 'post', PATH, dto);
      await cls.updateOne({ _id: toan }, { studentIds });
      expect(res.status).toBe(201);
      expect(await holders(res.body.id)).toEqual([
        'an',
        'binh',
        'chi',
        'gvQ2',
        'phChi',
        'phHaiCon',
      ]);
    });

    it('cùng requestId nhưng nội dung khác: 409, không gửi gì thêm', async () => {
      const dto = draft({ scope: 'class', classId: toan });
      await send('admin', 'post', PATH, dto);
      for (const change of [
        { title: 'Khác' },
        { body: 'Khác' },
        { roles: ['student'] },
        { scope: 'all' },
        { classId: String(new Types.ObjectId()) },
      ]) {
        const res = await send('admin', 'post', PATH, { ...dto, ...change });
        expect(res).toMatchObject({
          status: 409,
          body: { code: 'REQUEST_ID_REUSED' },
        });
      }
      expect(await m('Notification').countDocuments()).toBe(6);
    });
  });

  it('đã đọc: đếm theo người, đọc lại không tăng, xoá không giảm', async () => {
    const { id: first } = (await publish({ scope: 'class', classId: toan }))
      .body;
    const { id: second } = (await publish({ title: 'Tin 2' })).body;
    const own = (await inbox('an')).find((n) => n.announcementId === first);
    for (const _ of [1, 2]) {
      await send('an', 'patch', `/notifications/${own._id}/read`);
    }
    expect((await details(first)).readCount).toBe(1);
    await send('phHaiCon', 'patch', '/notifications/read-all');
    await send('phHaiCon', 'patch', '/notifications/read-all');
    expect((await details(first)).readCount).toBe(2);
    expect((await details(second)).readCount).toBe(1);
    await send('an', 'delete', `/notifications/${own._id}`);
    await send('phHaiCon', 'delete', '/notifications');
    // Xoá khi chưa đọc thì không tính là đã đọc.
    await send('binh', 'delete', '/notifications');
    expect(await details(first)).toMatchObject({
      readCount: 2,
      recipientCount: 6,
    });
  });

  describe('thu hồi', () => {
    it('gỡ khỏi danh sách và số chưa đọc của mọi người; gọi lại vẫn 200; thông báo khác còn nguyên', async () => {
      const dto = draft({ scope: 'class', classId: toan });
      const { id: gone } = (await send('admin', 'post', PATH, dto)).body;
      const { id: kept } = (await publish({ title: 'Tin 2' })).body;
      const own = (await inbox('an')).find((n) => n.announcementId === gone);
      await send('an', 'patch', `/notifications/${own._id}/read`);

      const first = await send('admin', 'post', `${PATH}/${gone}/recall`);
      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({
        id: gone,
        recalledAt: expect.any(String),
        readCount: 1,
        recipientCount: 6,
      });
      const again = await send('admin', 'post', `${PATH}/${gone}/recall`);
      expect(again).toMatchObject({ status: 200, body: first.body });
      expect(await holders(gone)).toEqual([]);
      expect(await holders(kept)).toHaveLength(10);
      expect(
        (await send('binh', 'get', '/notifications/unread-count')).body.count,
      ).toBe(1);
      expect(
        (await send('an', 'patch', `/notifications/${own._id}/read`)).status,
      ).toBe(404);
      // Gửi lại yêu cầu cũ không làm thông báo đã thu hồi sống lại.
      const resent = await send('admin', 'post', PATH, dto);
      expect(resent.body.recalledAt).toBe(first.body.recalledAt);
      expect(await holders(gone)).toEqual([]);
    });

    it('thu hồi bản gửi dở: gửi lại yêu cầu cũ không gửi cho ai', async () => {
      const spy = jest
        .spyOn(app.get(NotificationsService), 'createManyOnce')
        .mockRejectedValueOnce(new Error('mất kết nối'));
      const dto = draft();
      expect((await send('admin', 'post', PATH, dto)).status).toBe(500);
      const { _id } = await m('Announcement').findOne().lean<Json>();
      await send('admin', 'post', `${PATH}/${_id}/recall`);
      expect((await send('admin', 'post', PATH, dto)).status).toBe(201);
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it('thu hồi khi đang gửi cho 2.100 người: không ai còn thông báo; gửi xong thì đủ từng người', async () => {
      const extra = Array.from({ length: 2100 }, (_, i) => ({
        _id: new Types.ObjectId(),
        name: `HS ${i}`,
        email: `hs${i}@nhieu.test`,
        role: 'student',
        status: 'active',
        passwordHash: 'x',
      }));
      await m('User').insertMany(extra);
      try {
        const service = app.get(NotificationsService);
        const write = service.createManyOnce.bind(service);
        const spy = jest
          .spyOn(service, 'createManyOnce')
          .mockImplementationOnce(async (items) => {
            const { _id } = await m('Announcement').findOne().lean<Json>();
            await send('admin', 'post', `${PATH}/${_id}/recall`);
            return write(items);
          });
        const stopped = await publish({ roles: ['student'] });
        expect(stopped.body.recalledAt).not.toBeNull();
        expect(spy).toHaveBeenCalledTimes(1);
        expect(await m('Notification').countDocuments()).toBe(0);

        const sent = await publish({ roles: ['student'] });
        expect(sent.body.recipientCount).toBe(2104);
        expect(spy).toHaveBeenCalledTimes(4);
        expect(
          (
            await m('Notification').distinct('userId', {
              announcementId: sent.body.id,
            })
          ).length,
        ).toBe(2104);
        await send('admin', 'post', `${PATH}/${sent.body.id}/recall`);
        expect(await m('Notification').countDocuments()).toBe(0);
      } finally {
        await m('User').deleteMany({ _id: { $in: extra.map((u) => u._id) } });
      }
    }, 60000);
  });

  it('lịch sử: mới nhất trước, tải theo con trỏ, tìm theo tiêu đề và nội dung', async () => {
    for (let i = 1; i <= 5; i++) {
      await publish({
        title: `Tin ${i}`,
        body: i === 2 ? 'Học phí tháng 1' : 'x',
      });
    }
    const titles: string[] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const query = new URLSearchParams({ limit: '2', cursor });
      const { status, body } = await send('admin', 'get', `${PATH}?${query}`);
      expect(status).toBe(200);
      titles.push(...body.items.map((i: Json) => i.title));
      cursor = body.nextCursor;
    }
    expect(titles).toEqual(['Tin 5', 'Tin 4', 'Tin 3', 'Tin 2', 'Tin 1']);
    const find = async (q: string) =>
      (
        await send('admin', 'get', `${PATH}?q=${encodeURIComponent(q)}`)
      ).body.items.map((i: Json) => i.title);
    expect(await find('hoc phi')).toEqual(['Tin 2']);
    expect(await find('tin 4')).toEqual(['Tin 4']);
    expect(await find('.*')).toEqual([]);
    const all = (await send('admin', 'get', PATH)).body;
    expect(all.items).toHaveLength(5);
    expect(JSON.stringify(all)).not.toMatch(/recipients"|readBy|deliveredAt/);
  });

  it('dữ liệu sai thì 400, không có thì 404', async () => {
    for (const bad of [
      { requestId: 'x' },
      { requestId: undefined },
      { title: '  ' },
      { title: 'a'.repeat(101) },
      { body: '' },
      { body: 'a'.repeat(1001) },
      { roles: [] },
      { roles: ['admin'] },
      { roles: ['student', 'student'] },
      { scope: 'x' },
      { scope: 'branch' },
      { scope: 'class', classId: 'x' },
      { sentBy: 'x' },
    ]) {
      expect([bad, (await publish(bad)).status]).toEqual([bad, 400]);
    }
    for (const query of [
      '',
      '?roles=&scope=all',
      '?roles=student,x&scope=all',
      '?roles=student&scope=class',
    ]) {
      expect(
        (await send('admin', 'get', `${PATH}/audience${query}`)).status,
      ).toBe(400);
    }
    expect((await send('admin', 'get', `${PATH}?cursor=x`)).status).toBe(400);
    expect(
      (await publish({ title: 'a'.repeat(100), body: 'a'.repeat(1000) }))
        .status,
    ).toBe(201);
    const none = String(new Types.ObjectId());
    expect((await publish({ scope: 'class', classId: none })).status).toBe(404);
    expect((await publish({ scope: 'branch', branchId: none })).status).toBe(
      404,
    );
    for (const bad of [none, 'x']) {
      expect((await send('admin', 'get', `${PATH}/${bad}`)).status).toBe(404);
      expect(
        (await send('admin', 'post', `${PATH}/${bad}/recall`)).status,
      ).toBe(404);
    }
  });

  it('chỉ admin dùng được; người khác không giả được thông báo từ trung tâm', async () => {
    const { id: one } = (await publish()).body;
    await m('Notification').deleteMany({});
    for (const who of ['gv', 'an', 'phChi']) {
      for (const [method, path] of [
        ['get', `${PATH}/audience?roles=student&scope=all`],
        ['get', PATH],
        ['get', `${PATH}/${one}`],
        ['post', PATH],
        ['post', `${PATH}/${one}/recall`],
      ] as const) {
        expect((await send(who, method, path, draft())).status).toBe(403);
      }
    }
    expect((await details(one)).recalledAt).toBeNull();
    const fake = { title: 'a', body: 'b', type: 'announcement' };
    await send('gvQ2', 'post', '/notifications', { ...fake, userId: id.an });
    expect((await inbox('an'))[0].type).toBe('info');
    expect(
      (
        await send('gvQ2', 'post', '/notifications', {
          ...fake,
          userId: id.an,
          announcementId: one,
        })
      ).status,
    ).toBe(400);
  });
});
