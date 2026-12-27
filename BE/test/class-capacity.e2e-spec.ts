/**
 * CLS-02: sĩ số tối đa ở mọi đường thêm học sinh vào lớp.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import * as ExcelJS from 'exceljs';
import { AppModule } from '../src/app.module';
import { AppValidationPipe } from '../src/common/validation';

describe('CLS-02: sĩ số tối đa (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let token: string;
  let hash: string;
  let n = 0;
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const http = () => request(app.getHttpServer());
  const call = (method: 'get' | 'post' | 'patch', url: string, body?: object) =>
    http()[method](url).set('Authorization', `Bearer ${token}`).send(body);
  const user = async (role = 'student') =>
    String(
      (
        await m('User').create({
          name: `Em ${++n}`,
          email: `u${n}@cap.test`,
          role,
          status: 'active',
          passwordHash: hash,
        })
      )._id,
    );
  const users = async (count: number) => {
    const out: string[] = [];
    for (let i = 0; i < count; i++) out.push(await user());
    return out;
  };
  const cls = async (extra: object = {}) =>
    String((await m('ClassEntity').create({ name: 'Toán', ...extra }))._id);
  const raw = async (id: string): Promise<any> =>
    m('ClassEntity').collection.findOne({ _id: new Types.ObjectId(id) });
  const members = async (id: string) => (await raw(id)).studentIds.map(String);
  const expectFull = (
    res: request.Response,
    maxStudents: number,
    remaining: number,
  ) =>
    expect([
      res.status,
      res.body.code,
      res.body.maxStudents,
      res.body.remaining,
    ]).toEqual([409, 'CLASS_FULL', maxStudents, remaining]);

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
    hash = await bcrypt.hash('Test123!', 4);
    await user('admin');
    token = (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'u1@cap.test', password: 'Test123!' })
    ).body.accessToken;
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('thêm một HS: hết chỗ => 409, không ghi gì', async () => {
    const [a, b] = await users(2);
    const lop = await cls({ maxStudents: 1 });
    await call('post', `/classes/${lop}/students`, { studentId: a }).expect(
      201,
    );
    const res = await call('post', `/classes/${lop}/students`, {
      studentId: b,
    });
    expectFull(res, 1, 0);
    expect(res.body.message).toBe('Lớp đã đủ sĩ số (tối đa 1 học sinh)');
    const doc = await raw(lop);
    expect([doc.studentIds.length, doc.enrollments.length]).toEqual([1, 1]);
  });

  it('thêm hàng loạt: nhận theo thứ tự tới khi đủ, em còn lại vào rejected', async () => {
    const [cu, a, b, c] = await users(4);
    const lop = await cls({ maxStudents: 3, studentIds: [cu] });
    const res = await call('post', `/classes/${lop}/students/bulk`, {
      studentIds: [cu, a, b, c],
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      added: [a, b],
      alreadyInClass: [cu],
      rejected: [
        {
          studentId: c,
          code: 'CLASS_FULL',
          message: 'Lớp đã đủ sĩ số (tối đa 3 học sinh)',
          conflicts: [],
        },
      ],
    });
    expect(res.body.rejected[0].studentName).toMatch(/^Em /);
    expect(await members(lop)).toEqual([cu, a, b]);
    expect((await raw(lop)).enrollments).toHaveLength(2);
  });

  it('nhiều yêu cầu cùng lúc: không vượt sĩ số, mỗi HS một dòng ghi danh', async () => {
    const ids = await users(12);
    const lop = await cls({ maxStudents: 5 });
    const res = await Promise.all(
      ids.map((studentId) =>
        call('post', `/classes/${lop}/students`, { studentId }).then(
          (r) => r.status,
        ),
      ),
    );
    expect(res.filter((s) => s === 201)).toHaveLength(5);
    expect(res.filter((s) => s === 409)).toHaveLength(7);
    const doc = await raw(lop);
    expect(new Set(doc.studentIds.map(String)).size).toBe(5);
    expect(doc.enrollments).toHaveLength(5);
  });

  it('tạo lớp và sửa danh sách HS: vượt => 409; lớp đang vượt vẫn sửa và bớt HS được', async () => {
    const [a, b, c] = await users(3);
    const before = await m('ClassEntity').countDocuments();
    expectFull(
      await call('post', '/classes', {
        name: 'Mới',
        maxStudents: 2,
        studentIds: [a, b, c],
      }),
      2,
      2,
    );
    expect(await m('ClassEntity').countDocuments()).toBe(before);

    const lop = await cls({ maxStudents: 1, studentIds: [a, b] });
    expectFull(
      await call('patch', `/classes/${lop}`, { studentIds: [a, b, c] }),
      1,
      0,
    );
    await call('patch', `/classes/${lop}`, {
      name: 'Đổi tên',
      studentIds: [a, b],
    }).expect(200);
    await call('patch', `/classes/${lop}`, { studentIds: [c] }).expect(200);
    // Tăng sĩ số và thêm HS trong cùng một lần lưu.
    await call('patch', `/classes/${lop}`, {
      maxStudents: 3,
      studentIds: [a, b, c],
    }).expect(200);
    expect(await members(lop)).toEqual([a, b, c]);
  });

  it('lớp cũ chưa đặt sĩ số: tính là 30', async () => {
    const ids = await users(31);
    const lop = await cls({ studentIds: ids.slice(0, 30) });
    await m('ClassEntity').collection.updateOne(
      { _id: new Types.ObjectId(lop) },
      { $unset: { maxStudents: '' } },
    );
    expectFull(
      await call('post', `/classes/${lop}/students`, { studentId: ids[30] }),
      30,
      0,
    );
    await m('ClassEntity').collection.updateOne(
      { _id: new Types.ObjectId(lop) },
      { $pop: { studentIds: 1 } } as never,
    );
    await call('post', `/classes/${lop}/students`, {
      studentId: ids[30],
    }).expect(201);
  });

  it('dữ liệu cũ lưu maxStudents dạng chuỗi: vẫn thêm được và vẫn chặn đúng sĩ số', async () => {
    const [a, b, c] = await users(3);
    const lop = await cls();
    await m('ClassEntity').collection.updateOne(
      { _id: new Types.ObjectId(lop) },
      { $set: { maxStudents: '2' } },
    );
    await call('post', `/classes/${lop}/students`, { studentId: a }).expect(
      201,
    );
    const res = await call('post', `/classes/${lop}/students/bulk`, {
      studentIds: [b, c],
    });
    expect(res.body).toMatchObject({
      added: [b],
      rejected: [{ studentId: c, code: 'CLASS_FULL' }],
    });
  });

  it('tài khoản đã bị xoá mà id còn trong lớp: không chiếm chỗ', async () => {
    const [a, b, c, d] = await users(4);
    const gone = () => new Types.ObjectId();
    const lop = await cls({ maxStudents: 3, studentIds: [a, gone(), gone()] });
    await call('post', `/classes/${lop}/students`, { studentId: b }).expect(
      201,
    );
    const res = await call('post', `/classes/${lop}/students/bulk`, {
      studentIds: [c, d],
    });
    expect(res.body).toMatchObject({
      added: [c],
      rejected: [
        { studentId: d, message: 'Lớp đã đủ sĩ số (tối đa 3 học sinh)' },
      ],
    });
    expectFull(
      await call('post', `/classes/${lop}/students`, { studentId: d }),
      3,
      0,
    );
  });

  it('lớp đã lưu trữ: không gỡ được HS, giữ danh sách và ngày vào lớp', async () => {
    const [a] = await users(1);
    const lop = await cls({ maxStudents: 3 });
    await call('post', `/classes/${lop}/students`, { studentId: a });
    await call('post', `/classes/${lop}/archive`, {}).expect(200);
    const res = await http()
      .delete(`/classes/${lop}/students/${a}`)
      .set('Authorization', `Bearer ${token}`);
    expect([res.status, res.body.code]).toEqual([409, 'RECORD_ARCHIVED']);
    expect(await members(lop)).toEqual([a]);
    expect((await raw(lop)).enrollments).toHaveLength(1);
  });

  it('id viết hoa của HS đã trong lớp: báo đã có trong lớp, không treo', async () => {
    const [a] = await users(1);
    const lop = await cls({ studentIds: [a] });
    const res = await call('post', `/classes/${lop}/students`, {
      studentId: a.toUpperCase(),
    });
    expect([res.status, res.body.message]).toEqual([
      400,
      'Học sinh đã có trong lớp này',
    ]);
  });

  it('câu ghi không khớp mãi: dừng sau số lần thử có hạn, bảo thử lại, không ghi gì', async () => {
    const [a, b] = await users(2);
    const lop = await cls();
    const collection = m('ClassEntity').collection;
    const spy = jest
      .spyOn(collection, 'updateOne')
      .mockResolvedValue({ matchedCount: 0, modifiedCount: 0 } as never);
    try {
      const one = await call('post', `/classes/${lop}/students`, {
        studentId: a,
      });
      expect([one.status, one.body.code]).toEqual([409, 'CLASS_BUSY']);
      expect(spy.mock.calls.length).toBeLessThanOrEqual(20);
      const many = await call('post', `/classes/${lop}/students/bulk`, {
        studentIds: [a, b],
      });
      expect(many.body).toMatchObject({
        added: [],
        rejected: [
          { studentId: a, code: 'CLASS_BUSY', conflicts: [] },
          { studentId: b, code: 'CLASS_BUSY', conflicts: [] },
        ],
      });
    } finally {
      spy.mockRestore();
    }
    expect(await members(lop)).toEqual([]);
  });

  it('duyệt chuyển lớp vào lớp đầy: 409, HS ở lại lớp cũ, yêu cầu vẫn chờ; có chỗ thì duyệt được', async () => {
    const [hs, khac] = await users(2);
    const from = await cls({ studentIds: [hs] });
    const to = await cls({ maxStudents: 1, studentIds: [khac] });
    const reqId = String(
      (
        await m('ApprovalRequest').create({
          type: 'class_transfer',
          userId: hs,
          status: 'pending',
          metadata: { studentId: hs, fromClassId: from, toClassId: to },
        })
      )._id,
    );
    const approve = () =>
      call('post', `/admin/class-transfer-requests/${reqId}/approve`);
    expectFull(await approve(), 1, 0);
    expect(await members(from)).toEqual([hs]);
    expect(await members(to)).toEqual([khac]);
    expect(
      (await m('ApprovalRequest').findById(reqId).lean<any>()).status,
    ).toBe('pending');
    await m('ClassEntity').updateOne({ _id: to }, { maxStudents: 2 });
    expect((await approve()).status).toBeLessThan(300);
    expect(await members(to)).toEqual([khac, hs]);
  });

  it('import: HS còn chỗ vẫn vào lớp, phần còn lại báo ở classError', async () => {
    const branch = String(
      (await m('Branch').create({ name: 'CS1', address: 'x' }))._id,
    );
    const lop = await cls({ maxStudents: 1 });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('HS');
    ws.addRow(['Họ tên', 'Email']);
    ws.addRow(['An', 'an@cap.test']);
    ws.addRow(['Bình', 'binh@cap.test']);
    const res = await request(app.getHttpServer())
      .post('/imports/users')
      .set('Authorization', `Bearer ${token}`)
      .field({ role: 'student', branchId: branch, classId: lop })
      .attach('file', Buffer.from(await wb.xlsx.writeBuffer()), {
        filename: 'hs.xlsx',
        contentType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    expect(res.body).toMatchObject({
      successful: 2,
      enrolled: 1,
      classError: 'Bình: Lớp đã đủ sĩ số (tối đa 1 học sinh)',
    });
  });
});
