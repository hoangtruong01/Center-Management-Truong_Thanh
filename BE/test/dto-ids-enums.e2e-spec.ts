/**
 * DAT-11: id và enum sai ở lớp, buổi, thao tác hàng loạt trả 400 có mã và câu tiếng Việt, không 500.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { AppValidationPipe } from '../src/common/validation';

const HOUR = 3600_000;

describe('DAT-11: kiểm id và enum (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let token: string;
  let gv: string;
  let hs: string;
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const http = () => request(app.getHttpServer());
  const call = (method: 'get' | 'post' | 'patch', url: string, body?: object) =>
    http()[method](url).set('Authorization', `Bearer ${token}`).send(body);
  const at = (h: number) => ({
    startTime: new Date(Date.now() + h * HOUR).toISOString(),
    endTime: new Date(Date.now() + (h + 1) * HOUR).toISOString(),
  });
  const range = `startDate=${new Date(Date.now() - 99 * HOUR).toISOString()}&endDate=${new Date(Date.now() + 999 * HOUR).toISOString()}`;
  const invalid = async (r: request.Test, text: string) => {
    const res = await r;
    expect([res.status, res.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(res.body.message).toContain(text);
  };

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
    const passwordHash = await bcrypt.hash('Test123!', 4);
    const user = async (role: string) =>
      String(
        (
          await m('User').create({
            name: role,
            email: `${role}@d11.test`,
            passwordHash,
            role,
            status: 'active',
          })
        )._id,
      );
    await user('admin');
    gv = await user('teacher');
    hs = await user('student');
    token = (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'admin@d11.test', password: 'Test123!' })
    ).body.accessToken;
  });
  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('lớp: id và trạng thái sai => 400', async () => {
    const id = String((await m('ClassEntity').create({ name: 'Lớp' }))._id);
    for (const send of [
      (b: object) => call('post', '/classes', { name: 'A', ...b }),
      (b: object) => call('patch', `/classes/${id}`, b),
    ]) {
      await invalid(send({ teacherId: 'sai' }), 'Giáo viên không hợp lệ');
      await invalid(send({ branchId: 'sai' }), 'Cơ sở không hợp lệ');
      await invalid(send({ studentIds: ['sai'] }), 'Học sinh không hợp lệ');
      await invalid(send({ status: 'xong' }), 'Trạng thái lớp không hợp lệ');
    }
    await call('patch', `/classes/${id}`, { status: null }).expect(200);
    expect(
      (await m('ClassEntity').find().lean()).map((c: any) => c.status),
    ).toEqual(['active']);
  });

  it('gán người không phải giáo viên cho lớp, buổi => 400 INVALID_TEACHER', async () => {
    const id = String((await m('ClassEntity').create({ name: 'Lớp' }))._id);
    const ses = String(
      (await m('Session').create({ classId: id, ...at(1) }))._id,
    );
    for (const teacherId of [hs, String(new Types.ObjectId())]) {
      for (const [method, url, body] of [
        ['post', '/classes', { name: 'A', teacherId }],
        ['patch', `/classes/${id}`, { teacherId }],
        ['post', '/sessions', { classId: id, teacherId, ...at(5) }],
        ['patch', `/sessions/${ses}`, { teacherId }],
      ] as const) {
        const res = await call(method, url, body);
        expect([res.status, res.body.code]).toEqual([400, 'INVALID_TEACHER']);
      }
    }
    await call('patch', `/sessions/${ses}`, { teacherId: gv }).expect(200);
    await call('patch', `/classes/${id}`, { teacherId: gv }).expect(200);
  });

  it('gán giáo viên đã lưu trữ cho lớp, buổi => 409 RECORD_ARCHIVED; buổi đang có GV đó vẫn sửa được', async () => {
    const left = String(
      (
        await m('User').create({
          name: 'Đã nghỉ',
          email: 'nghi@d11.test',
          passwordHash: 'x',
          role: 'teacher',
          status: 'locked',
          archivedAt: new Date(),
        })
      )._id,
    );
    const id = String((await m('ClassEntity').create({ name: 'Lớp' }))._id);
    const ses = String(
      (await m('Session').create({ classId: id, ...at(1) }))._id,
    );
    const before = await m('Session').countDocuments();
    for (const [method, url, body] of [
      ['post', '/classes', { name: 'A', teacherId: left }],
      ['patch', `/classes/${id}`, { teacherId: left }],
      ['post', '/sessions', { classId: id, teacherId: left, ...at(5) }],
      ['patch', `/sessions/${ses}`, { teacherId: left }],
    ] as const) {
      const res = await call(method, url, body);
      expect([res.status, res.body.code]).toEqual([409, 'RECORD_ARCHIVED']);
    }
    expect(await m('Session').countDocuments()).toBe(before);
    expect((await m('Session').findById(ses).lean<any>()).teacherId).toBe(
      undefined,
    );
    await m('Session').updateOne({ _id: ses }, { teacherId: left });
    await call('patch', `/sessions/${ses}`, {
      teacherId: left,
      note: 'Đổi phòng',
    }).expect(200);
  });

  it('dữ liệu cũ: lớp có GV không còn là giáo viên vẫn sửa được nếu không đổi GV', async () => {
    const id = String(
      (await m('ClassEntity').create({ name: 'Lớp', teacherId: hs }))._id,
    );
    await call('patch', `/classes/${id}`, {
      name: 'Mới',
      teacherId: hs,
    }).expect(200);
  });

  it('ô chọn để trống ("") = không đổi', async () => {
    const branchId = new Types.ObjectId();
    const id = String(
      (await m('ClassEntity').create({ name: 'Lớp', teacherId: gv, branchId }))
        ._id,
    );
    await call('patch', `/classes/${id}`, {
      teacherId: '',
      branchId: '',
    }).expect(200);
    const cls = await m('ClassEntity').findById(id).lean<any>();
    expect([String(cls.teacherId), String(cls.branchId)]).toEqual([
      gv,
      String(branchId),
    ]);

    const ses = String(
      (await m('Session').create({ classId: id, teacherId: gv, ...at(1) }))._id,
    );
    await call('patch', `/sessions/${ses}`, {
      teacherId: '',
      classId: '',
      note: 'x',
    }).expect(200);
    const s = await m('Session').findById(ses).lean<any>();
    expect([String(s.classId), String(s.teacherId), s.note]).toEqual([
      id,
      gv,
      'x',
    ]);
  });

  it('buổi học: id và enum sai => 400; lọc lịch bằng id sai => danh sách rỗng', async () => {
    await invalid(
      call('post', '/sessions', { classId: 'sai', ...at(1) }),
      'Lớp không hợp lệ',
    );
    await invalid(
      call('post', '/sessions', { teacherId: 'sai', ...at(1) }),
      'Giáo viên không hợp lệ',
    );
    await invalid(
      call('post', '/sessions', { type: 'sai', ...at(1) }),
      'Loại buổi học không hợp lệ',
    );
    const gen = { startDate: at(1).startTime, endDate: at(9).startTime };
    await invalid(
      call('post', '/sessions/generate', { classId: 'sai', ...gen }),
      'Lớp không hợp lệ',
    );
    await invalid(
      call('post', '/sessions/bulk', { classId: 'sai', sessions: [at(1)] }),
      'Lớp không hợp lệ',
    );
    for (const key of ['classId', 'teacherId', 'branchId']) {
      const res = await call('get', `/sessions/schedule?${range}&${key}=sai`);
      expect([res.status, res.body]).toEqual([200, []]);
    }
  });

  it('duyệt chuyển lớp hàng loạt: id sai hoặc quá 200 yêu cầu => 400', async () => {
    const many = Array.from({ length: 201 }, () =>
      String(new Types.ObjectId()),
    );
    for (const act of ['approve', 'reject']) {
      const url = `/admin/class-transfer-requests/bulk-${act}`;
      await invalid(
        call('post', url, { requestIds: ['sai'] }),
        'Yêu cầu không hợp lệ',
      );
      await invalid(
        call('post', url, { requestIds: many }),
        'Tối đa 200 yêu cầu mỗi lần',
      );
      expect(
        (await call('post', url, { requestIds: many.slice(1) })).body,
      ).toMatchObject({
        total: 200,
        success: 0,
        failed: 200,
      });
    }
  });

  it('danh sách chuyển lớp: tìm theo ký tự đặc biệt, trạng thái sai => 400', async () => {
    const kind = {
      type: 'class_transfer',
      status: 'pending',
      userId: new Types.ObjectId(hs),
    };
    await m('ApprovalRequest').collection.insertMany([
      { ...kind, metadata: { studentName: 'An (A+)' } },
      { ...kind, metadata: { studentName: 'Bình' } },
    ]);
    const find = (q: string) =>
      call('get', `/admin/class-transfer-requests?q=${encodeURIComponent(q)}`);
    expect((await find('(A+')).status).toBe(200);
    expect((await find('(A+')).body).toHaveLength(1);
    expect((await find('.*')).body).toHaveLength(0);
    await invalid(
      call('get', '/admin/class-transfer-requests?status=sai'),
      'Trạng thái yêu cầu không hợp lệ',
    );
  });
});
