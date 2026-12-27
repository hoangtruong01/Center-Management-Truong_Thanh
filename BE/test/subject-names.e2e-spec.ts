import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getConnectionToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { AppValidationPipe } from '../src/common/validation';
import { normalizeSubjects } from '../src/scripts/normalize-subjects';
import { vnDateTime } from '../src/utils/vn-time';

/**
 * Môn học chỉ lưu tên chuẩn ("Toán"). App đang cài vẫn gửi mã ("math") và dữ liệu cũ còn lưu mã:
 * - ghi: đổi mã sang tên, môn tự đặt giữ nguyên;
 * - lọc, tìm theo "Toán" vẫn ra bản ghi còn lưu "math";
 * - db:normalize-subjects đổi dữ liệu cũ.
 */
describe('Môn học lưu một kiểu (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let connection: Connection;
  const tokens: Record<string, string> = {};

  type Row = Record<string, any> & { _id: string };
  type Body = Record<string, unknown>;

  const CODES: Array<[code: string, name: string]> = [
    ['math', 'Toán'],
    ['literature', 'Ngữ văn'],
    ['english', 'Tiếng Anh'],
    ['physics', 'Vật lý'],
    ['chemistry', 'Hóa học'],
    ['biology', 'Sinh học'],
    ['history', 'Lịch sử'],
    ['geography', 'Địa lý'],
    ['informatics', 'Tin học'],
    ['other', 'Khác'],
  ];

  const oid = (n: number) =>
    new Types.ObjectId(n.toString(16).padStart(24, '0'));
  const id = (n: number) => oid(n).toHexString();
  const db = () => connection.db!;

  const send = (
    method: 'get' | 'post' | 'patch',
    path: string,
    body?: Body,
    who = 'admin',
  ) => {
    const http = request(app.getHttpServer());
    const req = http[method](path).set(
      'Authorization',
      `Bearer ${tokens[who]}`,
    );
    return method === 'get' ? req.query(body ?? {}) : req.send(body);
  };
  const idsOf = (rows: Row[]) => rows.map((r) => r._id).sort();
  const found = async (path: string, params: Body, who = 'admin') =>
    idsOf(
      (await send('get', path, { page: 1, ...params }, who).expect(200)).body
        .items,
    );

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new AppValidationPipe());
    await app.init();
    connection = app.get<Connection>(getConnectionToken());

    // Dữ liệu cũ: ghi thẳng, môn còn lưu bằng mã.
    const passwordHash = await bcrypt.hash('Test123!', 4);
    const user = (n: number, email: string, role: string, extra = {}) => ({
      _id: oid(n),
      name: email,
      email: `${email}@subject.test`,
      role,
      status: 'active',
      passwordHash,
      ...extra,
    });
    await db()
      .collection('users')
      .insertMany([
        user(0xa1, 'admin', 'admin'),
        user(0xa2, 'student', 'student'),
        user(0xa3, 'gv-ma', 'teacher', { subjects: ['math', 'Võ cổ truyền'] }),
        user(0xa4, 'gv-ten', 'teacher', { subjects: ['Toán'] }),
        user(0xa5, 'gv-ca-hai', 'teacher', {
          subjects: ['Toán', 'math', 'physics'],
        }),
        user(0xa6, 'gv-khac', 'teacher', { subjects: ['Toán tư duy'] }),
      ]);
    const cls = (n: number, subject?: string) => ({
      _id: oid(n),
      name: `Lớp ${n}`,
      studentIds: [],
      status: 'active',
      ...(subject === undefined ? {} : { subject }),
    });
    await db()
      .collection('classentities')
      .insertMany([
        cls(0xc1, 'math'),
        cls(0xc2, 'Toán'),
        cls(0xc3, 'literature'),
        cls(0xc4, 'mathematics'),
        cls(0xc5),
      ]);
    const startTime = vnDateTime('2026-03-10', '18:00');
    await db()
      .collection('sessions')
      .insertMany(
        ['math', 'Toán', 'other'].map((subject, i) => ({
          _id: oid(0x101 + i),
          classId: oid(0xc5),
          subject,
          startTime,
          endTime: new Date(startTime.getTime() + 5_400_000),
          type: 'makeup',
          status: 'approved',
        })),
      );
    await db()
      .collection('classpaymentrequests')
      .insertMany(
        ['math', 'Toán', 'chemistry'].map((classSubject, i) => ({
          _id: oid(0x401 + i),
          classId: oid(0xc1 + i),
          title: 'Học phí',
          className: 'Lớp',
          classSubject,
          amount: 1,
          totalCollected: 10 ** i,
          status: 'active',
        })),
      );
    await db()
      .collection('studentpaymentrequests')
      .insertOne({ _id: oid(0x501), classSubject: 'math', finalAmount: 1 });
    await db()
      .collection('payments')
      .insertMany(
        ['math, literature', 'Toán, math', 'Toán', 'physics, Võ'].map(
          (subjectName, i) => ({
            _id: oid(0x301 + i),
            studentId: oid(0xa2),
            paidBy: oid(0xa2),
            requestIds: [],
            amount: 500_000,
            method: 'CASH',
            status: 'success',
            vnpTxnRef: `ref-${i}`,
            subjectName,
            createdAt: startTime,
          }),
        ),
      );
    await db()
      .collection('orders')
      .insertOne({
        _id: oid(0x601),
        items: [
          { classId: oid(0xc1), classSubject: 'math', classFee: 100 },
          { classId: oid(0xc2), classSubject: 'Toán', classFee: 200 },
          { classId: oid(0xc3), classFee: 300 },
          { classId: oid(0xc3), classSubject: 'literature', classFee: 400 },
        ],
      });

    for (const who of ['admin', 'student']) {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: `${who}@subject.test`, password: 'Test123!' })
        .expect(201);
      tokens[who] = res.body.accessToken;
    }
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('Lọc và tìm khi dữ liệu cũ còn lưu mã', () => {
    const TEACHERS = [0xa3, 0xa4, 0xa5].map(id);

    it('Giáo viên dạy "Toán" gồm cả người đang lưu "math", và ngược lại', async () => {
      for (const subject of ['Toán', 'math']) {
        expect(await found('/users', { subject })).toEqual(TEACHERS);
        const unpaged = await send('get', '/users', { subject }).expect(200);
        expect(idsOf(unpaged.body)).toEqual(TEACHERS);
        const path = `/users/teachers/by-subject/${encodeURIComponent(subject)}`;
        const bySubject = await send('get', path).expect(200);
        expect(idsOf(bySubject.body)).toEqual(TEACHERS);
      }
      expect(await found('/users', { subject: 'Toán tư duy' })).toEqual([
        id(0xa6),
      ]);
      expect(await found('/users', { subject: 'Hóa học' })).toEqual([]);
    });

    it.each(['Toán', 'toan', 'TOÁN'])('Tìm lớp "%s"', async (q) => {
      expect(await found('/classes', { q })).toEqual([0xc1, 0xc2].map(id));
    });

    it('Tìm một phần tên môn; mã chỉ khớp nguyên cả mã', async () => {
      expect(await found('/classes', { q: 'văn' })).toEqual([id(0xc3)]);
      expect(await found('/classes', { q: 'mathematics' })).toEqual([id(0xc4)]);
      expect(await found('/classes', { q: 'vật lý' })).toEqual([]);
    });

    it('Tìm buổi học, khoản thu, giao dịch theo tên môn', async () => {
      const day = { from: '2026-03-10', to: '2026-03-10' };
      expect(await found('/sessions', { ...day, q: 'toán' })).toEqual(
        [0x101, 0x102].map(id),
      );
      expect(await found('/sessions', { ...day, q: 'khác' })).toEqual([
        id(0x103),
      ]);
      const fees = '/payment-requests/class';
      expect(await found(fees, { q: 'toán' })).toEqual([0x401, 0x402].map(id));
      expect(await found(fees, { q: 'hóa' })).toEqual([id(0x403)]);
      const { body } = await send('get', `${fees}/summary`, { q: 'toán' });
      expect(body).toMatchObject({ requestCount: 2, totalCollected: 11 });
      const mine = (q: string) => found('/payments/my', { q }, 'student');
      expect(await mine('ngữ văn')).toEqual([id(0x301)]);
      expect(await mine('toán')).toEqual([0x301, 0x302, 0x303].map(id));
      expect(await mine('vật lý')).toEqual([id(0x304)]);
    });
  });

  describe('Khi ghi: mã đổi sang tên chuẩn', () => {
    it.each(CODES)('Tạo lớp gửi "%s" thì lưu "%s"', async (code, name) => {
      const { body } = await send('post', '/classes', {
        name: `Lớp ${code}`,
        subject: code,
      }).expect(201);
      expect(body.subject).toBe(name);
      const saved = await db()
        .collection('classentities')
        .findOne({ _id: new Types.ObjectId(body._id as string) });
      expect(saved?.subject).toBe(name);
    });

    it('Sửa lớp cũng đổi; môn tự đặt giữ nguyên, không báo lỗi', async () => {
      const { body } = await send('post', '/classes', {
        name: 'Lớp sửa môn',
        subject: 'Toán tư duy',
      }).expect(201);
      expect(body.subject).toBe('Toán tư duy');
      const patch = async (subject: string) =>
        (await send('patch', `/classes/${body._id}`, { subject }).expect(200))
          .body.subject;
      expect(await patch('english')).toBe('Tiếng Anh');
      for (const kept of ['Math', 'math nâng cao', 'constructor', 'Toán']) {
        expect(await patch(kept)).toBe(kept);
      }
    });

    it('Buổi học: tạo và sửa', async () => {
      const { body } = await send('post', '/sessions', {
        classId: id(0xc2),
        subject: 'physics',
        startTime: '2026-04-01T11:00:00.000Z',
        endTime: '2026-04-01T12:30:00.000Z',
        type: 'makeup',
      }).expect(201);
      expect(body.subject).toBe('Vật lý');
      const edited = await send('patch', `/sessions/${body._id}`, {
        subject: 'informatics',
      }).expect(200);
      expect(edited.body.subject).toBe('Tin học');
    });

    it('Giáo viên: đổi từng môn, bỏ môn lặp', async () => {
      const { body } = await send('post', '/users', {
        name: 'GV mới',
        email: 'gv-moi@subject.test',
        password: 'GiaoVien123!',
        role: 'teacher',
        phone: '0903333333',
        subjects: ['math', 'Võ cổ truyền', 'Toán', 'literature'],
      }).expect(201);
      const saved = () =>
        db()
          .collection('users')
          .findOne({ email: 'gv-moi@subject.test' })
          .then((u) => u?.subjects);
      expect(await saved()).toEqual(['Toán', 'Võ cổ truyền', 'Ngữ văn']);
      const userId = String(
        (await db().collection('users').findOne({ email: body.email }))!._id,
      );
      await send('patch', `/users/${userId}`, {
        subjects: ['history', 'Địa lý'],
      }).expect(200);
      expect(await saved()).toEqual(['Lịch sử', 'Địa lý']);
      await send('patch', `/users/${userId}`, { subjects: [] }).expect(200);
      expect(await saved()).toEqual([]);
    });

    it('Thông báo lịch học bù ghi tên môn', async () => {
      await db()
        .collection('classentities')
        .updateOne({ _id: oid(0xc2) }, { $set: { studentIds: [oid(0xa2)] } });
      await send('post', '/notifications/notify-makeup', {
        classId: id(0xc2),
        className: 'Lớp',
        subject: 'math',
        date: '01/04/2026',
        startTime: '18:00',
        endTime: '19:30',
        room: 'P1',
      }).expect(201);
      const note = await db()
        .collection('notifications')
        .findOne({ body: /Lịch học bù/ });
      expect(note?.body).toContain('môn Toán sẽ');
    });

    it('Sai kiểu dữ liệu vẫn 400', async () => {
      await send('post', '/classes', { name: 'X', subject: 1 }).expect(400);
      for (const subjects of ['math', [1], [null]]) {
        await send('patch', `/users/${id(0xa6)}`, { subjects }).expect(400);
      }
    });
  });

  describe('db:normalize-subjects', () => {
    const COLLECTIONS = [
      'classentities',
      'sessions',
      'users',
      'classpaymentrequests',
      'studentpaymentrequests',
      'orders',
      'payments',
    ];
    const snapshot = async () =>
      Promise.all(COLLECTIONS.map((c) => db().collection(c).find().toArray()));
    const values = async (collection: string, field: string, ids: number[]) =>
      (
        await db()
          .collection(collection)
          .find({ _id: { $in: ids.map(oid) } })
          .sort({ _id: 1 })
          .toArray()
      ).map((d) => d[field] as unknown);
    const counts = (report: Awaited<ReturnType<typeof normalizeSubjects>>) =>
      Object.fromEntries(
        report.fields.map((f) => [
          `${f.collection}.${f.field}`,
          [f.documents, f.written],
        ]),
      );

    it('Chạy thử: đếm đúng, không ghi gì, nêu môn ngoài danh sách chuẩn', async () => {
      const before = await snapshot();
      const report = await normalizeSubjects(connection, { apply: false });
      expect(await snapshot()).toEqual(before);
      expect(report).toMatchObject({
        mode: 'dry-run',
        documents: 13,
        written: 0,
      });
      expect(counts(report)).toEqual({
        'classentities.subject': [2, 0],
        'sessions.subject': [2, 0],
        'users.subjects': [2, 0],
        'classpaymentrequests.classSubject': [2, 0],
        'studentpaymentrequests.classSubject': [1, 0],
        'orders.items.classSubject': [1, 0],
        'payments.subjectName': [3, 0],
      });
      const users = report.fields.find((f) => f.collection === 'users')!;
      expect(users.otherNames.sort()).toEqual(['Toán tư duy', 'Võ cổ truyền']);
      expect(users.sampleIds.sort()).toEqual([0xa3, 0xa5].map(id));
    });

    it('Ghi thật: chỉ đổi môn, các trường khác y nguyên; chạy lại không đổi gì', async () => {
      const [order] = await db().collection('orders').find().toArray();
      const report = await normalizeSubjects(connection, { apply: true });
      expect([report.documents, report.written]).toEqual([13, 13]);

      expect(
        await values('classentities', 'subject', [0xc1, 0xc3, 0xc4, 0xc5]),
      ).toEqual(['Toán', 'Ngữ văn', 'mathematics', undefined]);
      expect(await values('sessions', 'subject', [0x101, 0x103])).toEqual([
        'Toán',
        'Khác',
      ]);
      expect(await values('users', 'subjects', [0xa3, 0xa5, 0xa6])).toEqual([
        ['Toán', 'Võ cổ truyền'],
        ['Toán', 'Vật lý'],
        ['Toán tư duy'],
      ]);
      expect(
        await values('classpaymentrequests', 'classSubject', [0x401, 0x403]),
      ).toEqual(['Toán', 'Hóa học']);
      expect(
        await values('studentpaymentrequests', 'classSubject', [0x501]),
      ).toEqual(['Toán']);
      expect(
        await values('payments', 'subjectName', [0x301, 0x302, 0x303, 0x304]),
      ).toEqual(['Toán, Ngữ văn', 'Toán', 'Toán', 'Vật lý, Võ']);
      const [math, , noSubject, literature] = order.items as Row[];
      expect(await values('orders', 'items', [0x601])).toEqual([
        [
          { ...math, classSubject: 'Toán' },
          order.items[1],
          noSubject,
          { ...literature, classSubject: 'Ngữ văn' },
        ],
      ]);

      const after = await snapshot();
      const again = await normalizeSubjects(connection, { apply: true });
      expect([again.documents, again.written]).toEqual([0, 0]);
      expect(await snapshot()).toEqual(after);
    });

    it('Bản ghi vừa được sửa trong lúc script chạy thì không bị đè', async () => {
      const classes = db().collection('classentities');
      await classes.insertOne({ _id: oid(0xcc), subject: 'math' });
      const { collection } = connection.models.ClassEntity;
      const write = collection.bulkWrite.bind(collection);
      const spy = jest
        .spyOn(collection, 'bulkWrite')
        .mockImplementationOnce(async (...args) => {
          await classes.updateOne(
            { _id: oid(0xcc) },
            { $set: { subject: 'Lập trình' } },
          );
          return write(...args);
        });
      const report = await normalizeSubjects(connection, { apply: true });
      spy.mockRestore();
      expect(counts(report)['classentities.subject']).toEqual([1, 0]);
      expect(await values('classentities', 'subject', [0xcc])).toEqual([
        'Lập trình',
      ]);
    });
  });
});
