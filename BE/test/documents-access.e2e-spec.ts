import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { AppModule } from '../src/app.module';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import {
  ClassEntity,
  ClassDocument,
} from '../src/classes/schemas/class.schema';
import {
  DocumentEntity,
  DocumentEntityDocument,
} from '../src/documents/schemas/document.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

/**
 * BE-02 module documents (G5a-2, G5a-3, G5a-6, G5a-8, G5a-9, G5a-10).
 * Chi nhánh B1: GV A, GV B, HS 1, HS 2, PH 1 (con HS 1). Chi nhánh B2: GV C.
 * Lớp 1: GV A; HS 1. Lớp 2: GV B; HS 2.
 * Tài liệu có sẵn: dA (GV A, lớp 1, có file), dB (GV B, lớp 2), dC (GV C, cộng đồng),
 * dLink (GV A, lớp 1, link ngoài), dEvil (cộng đồng, fileUrl cố trỏ ra ngoài thư mục).
 */
describe('Documents access (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let docs: Model<DocumentEntityDocument>;
  let rootDir: string;
  let storageDir: string;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const B1 = new Types.ObjectId();
  const B2 = new Types.ObjectId();

  const PASSWORD = 'Test123!';
  const PDF = Buffer.from('%PDF-1.4 tai lieu lop 1');
  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const oid = (k: string) => new Types.ObjectId(ids[k]);
  const filesOnDisk = () => readdirSync(storageDir).length;
  type Row = { _id: string };
  const idsOf = (rows: Row[]) => rows.map((r) => r._id).sort();
  const expectIds = (rows: Row[], keys: string[]) =>
    expect(idsOf(rows)).toEqual(keys.map((k) => ids[k]).sort());

  const upload = (
    who: string,
    fields: Record<string, string | string[]>,
    file?: {
      buf: Buffer;
      name: string;
      type: string;
    },
  ) => {
    const req = http().post('/documents/upload').set(as(who));
    for (const [k, v] of Object.entries(fields)) {
      for (const one of Array.isArray(v) ? v : [v]) req.field(k, one);
    }
    const f = file ?? {
      buf: PDF,
      name: 'bai-giang.pdf',
      type: 'application/pdf',
    };
    return req.attach('file', f.buf, { filename: f.name, contentType: f.type });
  };

  beforeAll(async () => {
    rootDir = mkdtempSync(join(tmpdir(), 'doc-files-'));
    storageDir = join(rootDir, 'documents');
    mkdirSync(storageDir);
    // File nằm NGOÀI thư mục tài liệu: không được đọc qua API.
    writeFileSync(join(rootDir, 'secret.txt'), 'bi mat');
    process.env.DOCUMENT_FILES_DIR = storageDir;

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

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const classes = app.get<Model<ClassDocument>>(
      getModelToken(ClassEntity.name),
    );
    docs = app.get<Model<DocumentEntityDocument>>(
      getModelToken(DocumentEntity.name),
    );

    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mk = (
      key: string,
      role: UserRole,
      extra: Record<string, unknown> = {},
    ) => ({
      name: key,
      email: `${key}@doc-test.com`,
      passwordHash,
      role,
      status: UserStatus.Active,
      branchId: B1,
      ...extra,
    });
    const created = await users.create([
      mk('admin', UserRole.Admin, { branchId: undefined }),
      mk('teacherA', UserRole.Teacher),
      mk('teacherB', UserRole.Teacher),
      mk('teacherC', UserRole.Teacher, { branchId: B2 }),
      mk('student1', UserRole.Student),
      mk('student2', UserRole.Student),
    ]);
    for (const u of created) ids[u.name] = u._id.toString();
    const [p1] = await users.create([
      mk('parent1', UserRole.Parent, { childrenIds: [ids.student1] }),
    ]);
    ids.parent1 = p1._id.toString();

    const [c1, c2] = await classes.create([
      {
        name: 'Lớp 1',
        teacherId: oid('teacherA'),
        studentIds: [oid('student1')],
        branchId: B1,
      },
      {
        name: 'Lớp 2',
        teacherId: oid('teacherB'),
        studentIds: [oid('student2')],
        branchId: B1,
      },
    ]);
    ids.class1 = c1._id.toString();
    ids.class2 = c2._id.toString();

    writeFileSync(join(storageDir, 'doc-seed-a.pdf'), PDF);
    const d = (owner: string, extra: Record<string, unknown>) => ({
      title: `${owner}-doc`,
      ownerTeacherId: oid(owner),
      visibility: 'class',
      fileUrl: '/uploads/documents/doc-seed-a.pdf',
      originalFileName: 'Bài giảng 1.pdf',
      ...extra,
    });
    const seeded = await docs.create([
      d('teacherA', { classIds: [oid('class1')] }),
      d('teacherB', { classIds: [oid('class2')] }),
      d('teacherC', { visibility: 'community', classIds: [] }),
      d('teacherA', {
        classIds: [oid('class1')],
        fileUrl: 'https://example.com/tai-lieu',
      }),
      d('teacherC', {
        visibility: 'community',
        fileUrl: '/uploads/documents/..\\secret.txt',
      }),
    ]);
    ['dA', 'dB', 'dC', 'dLink', 'dEvil'].forEach(
      (k, i) => (ids[k] = seeded[i]._id.toString()),
    );

    for (const key of [
      'admin',
      'teacherA',
      'teacherB',
      'teacherC',
      'student1',
      'student2',
      'parent1',
    ]) {
      const res = await http()
        .post('/auth/login')
        .send({ email: `${key}@doc-test.com`, password: PASSWORD })
        .expect(201);
      tokens[key] = res.body.accessToken;
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
    delete process.env.DOCUMENT_FILES_DIR;
    if (rootDir) rmSync(rootDir, { recursive: true, force: true });
  });

  describe('POST /documents/upload (G5a-6, G5a-8)', () => {
    it('GV tải lên cho lớp mình: 201; đuôi theo MIME; chi nhánh do server gán; không lộ email', async () => {
      const res = await upload(
        'teacherA',
        { title: 'Đề cương', classIds: JSON.stringify([ids.class1]) },
        { buf: PDF, name: 'de-cuong.html', type: 'application/pdf' },
      ).expect(201);
      expect(res.body.fileUrl).toMatch(
        /^\/uploads\/documents\/doc-[\w-]+\.pdf$/,
      );
      expect(res.body.originalFileName).toBe('de-cuong.html');
      expect(res.body.ownerTeacherId.name).toBe('teacherA');
      expect(res.body.ownerTeacherId.email).toBeUndefined();
      expect(res.body.classIds.map((c: Row) => c._id)).toEqual([ids.class1]);
      const saved = await docs.findByIdAndDelete(res.body._id).lean();
      expect(String(saved?.branchId)).toBe(B1.toString());
    });

    it('classIds gửi dạng nhiều field (mobile) hoặc 1 id: 201', async () => {
      const r1 = await upload('teacherA', {
        title: 'x',
        classIds: ids.class1,
      }).expect(201);
      expect(r1.body.classIds).toHaveLength(1);
      await docs.deleteOne({ _id: r1.body._id });
    });

    it('Không gửi lớp: GV được gắn mọi lớp mình dạy', async () => {
      const res = await upload('teacherB', { title: 'x' }).expect(201);
      expect(res.body.classIds.map((c: Row) => c._id)).toEqual([ids.class2]);
      await docs.deleteOne({ _id: res.body._id });
    });

    it('Lớp không dạy => 404, chi nhánh khác => 403, classIds sai => 400; không để lại file', async () => {
      const before = filesOnDisk();
      await upload('teacherA', {
        title: 'x',
        classIds: JSON.stringify([ids.class2]),
      }).expect(404);
      await upload('teacherA', { title: 'x', branchId: B2.toString() }).expect(
        403,
      );
      const bad = await upload('teacherA', {
        title: 'x',
        classIds: 'abc',
      }).expect(400);
      expect(bad.body.code).toBe('DOCUMENT_INVALID_CLASS_IDS');
      expect(filesOnDisk()).toBe(before);
    });

    it('Loại file không hỗ trợ => 400 DOCUMENT_FILE_TYPE_UNSUPPORTED; HS => 403', async () => {
      const res = await upload(
        'teacherA',
        { title: 'x' },
        { buf: Buffer.from('<script>'), name: 'a.html', type: 'text/html' },
      ).expect(400);
      expect(res.body.code).toBe('DOCUMENT_FILE_TYPE_UNSUPPORTED');
      await upload('student1', { title: 'x' }).expect(403);
    });

    it('SEC-05: body bị ValidationPipe từ chối => 400, không để lại file', async () => {
      const before = filesOnDisk();
      // Thiếu title, field lạ, visibility sai: đều bị chặn ở ValidationPipe, sau khi multer đã ghi file.
      await upload('teacherA', {}).expect(400);
      await upload('teacherA', { title: 'x', hacker: '1' }).expect(400);
      await upload('teacherA', { title: 'x', visibility: 'public' }).expect(
        400,
      );
      expect(filesOnDisk()).toBe(before);
    });

    it('SEC-05: nội dung không khớp MIME => 400 DOCUMENT_FILE_CONTENT_MISMATCH, không để lại file', async () => {
      const before = filesOnDisk();
      const fakes = [
        // HTML khai là PDF / ảnh / docx
        {
          buf: Buffer.from('<html><script>alert(1)</script>'),
          type: 'application/pdf',
        },
        { buf: Buffer.from('<svg onload=alert(1)>'), type: 'image/png' },
        {
          buf: Buffer.from('MZ\x90\x00 exe'),
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        },
        // PDF khai là JPEG
        { buf: PDF, type: 'image/jpeg' },
        // File nhị phân khai là text
        { buf: Buffer.from([0x4d, 0x5a, 0x00, 0x01]), type: 'text/plain' },
        // File rỗng
        { buf: Buffer.alloc(0), type: 'application/pdf' },
      ];
      for (const f of fakes) {
        const res = await upload(
          'teacherA',
          { title: 'x', classIds: ids.class1 },
          { buf: f.buf, name: 'a.pdf', type: f.type },
        ).expect(400);
        expect(res.body.code).toBe('DOCUMENT_FILE_CONTENT_MISMATCH');
      }
      expect(filesOnDisk()).toBe(before);
    });

    it('SEC-05: file thật đúng loại (PNG, GIF, DOCX, TXT tiếng Việt) => 201', async () => {
      const ok = [
        {
          buf: Buffer.concat([
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            Buffer.alloc(16),
          ]),
          name: 'anh.png',
          type: 'image/png',
          ext: '.png',
        },
        {
          buf: Buffer.from('GIF89a....'),
          name: 'a.gif',
          type: 'image/gif',
          ext: '.gif',
        },
        {
          buf: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
          name: 'de.docx',
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          ext: '.docx',
        },
        {
          buf: Buffer.from('Bài tập về nhà: giải phương trình'),
          name: 'bt.txt',
          type: 'text/plain',
          ext: '.txt',
        },
      ];
      for (const f of ok) {
        const res = await upload(
          'teacherA',
          { title: 'x', classIds: ids.class1 },
          f,
        ).expect(201);
        expect(res.body.fileUrl.endsWith(f.ext)).toBe(true);
        await docs.deleteOne({ _id: res.body._id });
      }
    });

    it('Không gửi file => 400 DOCUMENT_FILE_REQUIRED', async () => {
      const res = await http()
        .post('/documents/upload')
        .set(as('teacherA'))
        .field('title', 'x')
        .expect(400);
      expect(res.body.code).toBe('DOCUMENT_FILE_REQUIRED');
    });
  });

  describe('POST /documents (link ngoài)', () => {
    it('Link https: 201', async () => {
      const res = await http()
        .post('/documents')
        .set(as('teacherA'))
        .send({
          title: 'Link',
          fileUrl: 'https://example.com/a',
          classIds: [ids.class1],
        })
        .expect(201);
      await docs.deleteOne({ _id: res.body._id });
    });

    it('Đường dẫn nội bộ hoặc không phải http(s) => 400; thiếu link => 400 DOCUMENT_URL_REQUIRED', async () => {
      for (const fileUrl of [
        '/uploads/documents/doc-seed-a.pdf',
        'javascript:alert(1)',
        'file:///etc/passwd',
      ]) {
        await http()
          .post('/documents')
          .set(as('teacherA'))
          .send({ title: 'x', fileUrl })
          .expect(400);
      }
      const res = await http()
        .post('/documents')
        .set(as('teacherA'))
        .send({ title: 'x' })
        .expect(400);
      expect(res.body.code).toBe('DOCUMENT_URL_REQUIRED');
    });

    it('Gắn vào lớp không dạy => 404', async () => {
      await http()
        .post('/documents')
        .set(as('teacherA'))
        .send({
          title: 'x',
          fileUrl: 'https://example.com/a',
          classIds: [ids.class2],
        })
        .expect(404);
    });
  });

  describe('Đọc (G5a-2, G5a-3, G5a-9)', () => {
    it('community: mọi vai trò xem được, chỉ có tên người tạo', async () => {
      for (const who of ['student1', 'parent1', 'teacherA']) {
        const res = await http()
          .get('/documents/community')
          .set(as(who))
          .expect(200);
        expectIds(res.body, ['dC', 'dEvil']);
        expect(res.body[0].ownerTeacherId.email).toBeUndefined();
      }
    });

    it('for-student: cộng đồng + lớp mình', async () => {
      const res = await http()
        .get('/documents/for-student')
        .set(as('student1'))
        .expect(200);
      expectIds(res.body, ['dA', 'dC', 'dLink', 'dEvil']);
      const res2 = await http()
        .get('/documents/for-student')
        .set(as('student2'))
        .expect(200);
      expectIds(res2.body, ['dB', 'dC', 'dEvil']);
    });

    it('class/:classId: GV dạy lớp/admin xem được; GV khác lớp, id sai => 404', async () => {
      expectIds(
        (
          await http()
            .get(`/documents/class/${ids.class1}`)
            .set(as('teacherA'))
            .expect(200)
        ).body,
        ['dA', 'dLink'],
      );
      expectIds(
        (
          await http()
            .get(`/documents/class/${ids.class2}`)
            .set(as('admin'))
            .expect(200)
        ).body,
        ['dB'],
      );
      await http()
        .get(`/documents/class/${ids.class2}`)
        .set(as('teacherA'))
        .expect(404);
      await http().get('/documents/class/abc').set(as('teacherA')).expect(404);
    });

    it('my và teacher/:id', async () => {
      expectIds(
        (await http().get('/documents/my').set(as('teacherA')).expect(200))
          .body,
        ['dA', 'dLink'],
      );
      expectIds(
        (
          await http()
            .get(`/documents/teacher/${ids.teacherB}`)
            .set(as('admin'))
            .expect(200)
        ).body,
        ['dB'],
      );
      await http().get('/documents/teacher/abc').set(as('admin')).expect(404);
      await http()
        .get(`/documents/teacher/${ids.teacherB}`)
        .set(as('teacherA'))
        .expect(403);
    });

    it(':id: thành viên lớp, PH của HS, người tạo, admin xem được; người ngoài => 404', async () => {
      const get = (who: string, k: string) =>
        http()
          .get(`/documents/${ids[k] ?? k}`)
          .set(as(who));
      await get('student1', 'dA').expect(200);
      await get('parent1', 'dA').expect(200);
      await get('teacherA', 'dA').expect(200);
      await get('admin', 'dB').expect(200);
      await get('teacherC', 'dC').expect(200);
      await get('student2', 'dA').expect(404);
      await get('parent1', 'dB').expect(404);
      await get('teacherB', 'dA').expect(404);
      await get('admin', 'abc').expect(404);
      await get('admin', new Types.ObjectId().toString()).expect(404);
    });
  });

  describe('Tải file (G5a-2, G5a-8, G5a-10)', () => {
    it('Thành viên lớp tải được qua header; tăng lượt tải', async () => {
      const before = (await docs.findById(ids.dA).lean())?.downloadCount ?? 0;
      const res = await http()
        .get(`/documents/${ids.dA}/file`)
        .set(as('student1'))
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(Buffer.compare(res.body as Buffer, PDF)).toBe(0);
      expect(res.headers['content-disposition']).toMatch(/^attachment/);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      const after = (await docs.findById(ids.dA).lean())?.downloadCount ?? 0;
      expect(after).toBe(before + 1);
    });

    it('Người ngoài lớp => 404; token trên URL không được nhận => 401', async () => {
      await http()
        .get(`/documents/${ids.dA}/file`)
        .set(as('student2'))
        .expect(404);
      await http()
        .get(`/documents/${ids.dA}/file?token=${tokens.student1}`)
        .expect(401);
    });

    it('Link ngoài và đường dẫn cố thoát thư mục => 404', async () => {
      await http()
        .get(`/documents/${ids.dLink}/file`)
        .set(as('student1'))
        .expect(404);
      await http()
        .get(`/documents/${ids.dEvil}/file`)
        .set(as('student1'))
        .expect(404);
    });

    it('PATCH /:id/download: chỉ người xem được', async () => {
      await http()
        .patch(`/documents/${ids.dA}/download`)
        .set(as('student2'))
        .expect(404);
      await http()
        .patch(`/documents/${ids.dA}/download`)
        .set(as('student1'))
        .expect(200);
    });
  });

  describe('Sửa, chia sẻ, xoá (G5a-6)', () => {
    const patch = (
      who: string,
      path: string,
      body: Record<string, unknown> = {},
    ) => http().patch(`/documents/${path}`).set(as(who)).send(body);

    it('Người tạo sửa được; người khác => 404', async () => {
      const res = await patch('teacherA', ids.dA, {
        title: 'Bài giảng mới',
      }).expect(200);
      expect(res.body.title).toBe('Bài giảng mới');
      expect(res.body.ownerTeacherId.email).toBeUndefined();
      await patch('teacherB', ids.dA, { title: 'x' }).expect(404);
      await patch('student1', ids.dA, { title: 'x' }).expect(403);
      await patch('admin', ids.dB, { description: 'admin sửa' }).expect(200);
    });

    it('Gắn lớp không dạy => 404; đổi fileUrl => 400; chi nhánh khác => 403', async () => {
      await patch('teacherA', ids.dA, { classIds: [ids.class2] }).expect(404);
      await patch('teacherA', ids.dA, {
        fileUrl: 'https://example.com/x',
      }).expect(400);
      await patch('teacherA', ids.dA, { branchId: B2.toString() }).expect(403);
      const doc = await docs.findById(ids.dA).lean();
      expect(doc?.classIds.map(String)).toEqual([ids.class1]);
    });

    it('share-community / restrict-class: chỉ người tạo; đổi phạm vi xem theo', async () => {
      await patch('teacherB', `${ids.dA}/share-community`).expect(404);
      await patch('teacherA', `${ids.dA}/share-community`).expect(200);
      await http().get(`/documents/${ids.dA}`).set(as('student2')).expect(200);
      await patch('teacherA', `${ids.dA}/restrict-class`).expect(200);
      await http().get(`/documents/${ids.dA}`).set(as('student2')).expect(404);
    });

    it('DELETE: người khác => 404; người tạo xoá thì file trên đĩa cũng bị xoá', async () => {
      const up = await upload('teacherA', {
        title: 'Sẽ xoá',
        classIds: ids.class1,
      }).expect(201);
      const name = String(up.body.fileUrl).split('/').pop() as string;
      expect(existsSync(join(storageDir, name))).toBe(true);
      await http()
        .delete(`/documents/${up.body._id}`)
        .set(as('teacherB'))
        .expect(404);
      await http()
        .delete(`/documents/${up.body._id}`)
        .set(as('teacherA'))
        .expect(200);
      expect(existsSync(join(storageDir, name))).toBe(false);
      expect(await docs.findById(up.body._id)).toBeNull();
    });
  });
});
