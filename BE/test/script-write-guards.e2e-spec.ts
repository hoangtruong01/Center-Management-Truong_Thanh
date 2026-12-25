/**
 * Lớp chặn ghi của các script cũ: mặc định chạy thử, chỉ ghi khi có --apply --confirm <tên database>,
 * drop-test-db từ chối khi app dùng database "test", script boot AppModule không ghi gì lúc khởi động.
 * Chạy trên DB bộ nhớ, không đụng DB thật.
 */
import { execFile } from 'child_process';
import * as path from 'path';
import { NestFactory } from '@nestjs/core';
import { getConnectionToken } from '@nestjs/mongoose';
import mongoose, { Connection } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Db, MongoClient, ObjectId } from 'mongodb';
import { AppModule } from '../src/app.module';
import { AttendanceService } from '../src/attendance/attendance.service';
import { ClassesService } from '../src/classes/classes.service';
import {
  fixTeacherIds,
  runFixClassTeacherIds,
} from '../src/scripts/fix-class-teacher-ids';
import {
  createClassesForManh,
  runCreateClassesForManh,
} from '../src/scripts/create-classes-for-manh';
import { runDropTestDb } from '../src/scripts/drop-test-db';
import {
  bootClosingConnectionsOnError,
  createScriptAppContext,
} from '../src/scripts/script-app-context';
import { openIndexConnection, syncIndexes } from '../src/scripts/sync-indexes';
import { describeScriptError } from '../src/scripts/script-guards';
import { runSeed, seed } from '../src/seed';
import { seedFresh } from '../src/seed-fresh';

jest.setTimeout(120_000);

const BE_ROOT = path.resolve(__dirname, '..');

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Chạy script JS ở thư mục BE trong tiến trình riêng, MONGODB_URI trỏ vào DB bộ nhớ. */
function runNodeScript(
  file: string,
  args: string[],
  uri: string,
): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [path.join(BE_ROOT, file), ...args],
      {
        cwd: BE_ROOT,
        env: { ...process.env, MONGODB_URI: uri },
        timeout: 45_000,
      },
      (error, stdout, stderr) => {
        const code =
          error && typeof (error as { code?: unknown }).code === 'number'
            ? (error as { code: number }).code
            : error
              ? 1
              : 0;
        resolve({ code, stdout: String(stdout), stderr: String(stderr) });
      },
    );
  });
}

/**
 * Biến app cần để khởi động AppModule. Đặt sẵn ở đây như các file e2e khác, không trông vào BE/.env
 * (CI và worktree sạch không có .env; thiếu JWT_SECRET thì AppModule không khởi động được).
 * NODE_ENV ghim 'test': môi trường cha có NODE_ENV=production thì seed/script từ chối chạy và
 * app tắt autoIndex, các ca dưới đây sai theo.
 */
const BOOT_ENV = {
  NODE_ENV: 'test',
  JWT_SECRET: 'test-secret',
  REFRESH_JWT_SECRET: 'test-refresh',
  JWT_EXPIRES_IN: '15m',
  REFRESH_JWT_EXPIRES_IN: '7d',
} as const;

describe('script ghi dữ liệu: mặc định chạy thử, --apply --confirm mới ghi', () => {
  let mongo: MongoMemoryServer;
  let client: MongoClient;
  const savedBootEnv: Partial<Record<string, string | undefined>> = {};

  beforeAll(async () => {
    for (const [k, v] of Object.entries(BOOT_ENV)) {
      savedBootEnv[k] = process.env[k];
      process.env[k] = v;
    }
    mongo = await MongoMemoryServer.create();
    client = await new MongoClient(mongo.getUri()).connect();
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
    for (const k of Object.keys(BOOT_ENV)) {
      if (savedBootEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedBootEnv[k];
    }
  });

  describe('fix-class-teacher-ids', () => {
    let db: Db;
    const teacher = new ObjectId();
    const branch = new ObjectId();
    const student = new ObjectId();
    const legacyId = new ObjectId();
    const cleanId = new ObjectId();

    beforeAll(async () => {
      db = client.db('fixclass');
      await db.collection('classes').insertMany([
        {
          _id: legacyId,
          name: 'cũ',
          teacherId: teacher.toHexString(),
          branchId: branch.toHexString(),
          studentIds: [student.toHexString(), new ObjectId()],
        },
        {
          _id: cleanId,
          name: 'chuẩn',
          teacherId: teacher,
          branchId: branch,
          studentIds: [student],
        },
      ]);
    });

    it('chạy thử: chỉ đếm, không ghi', async () => {
      const before = await db.collection('classes').find().toArray();
      const result = await runFixClassTeacherIds(db, { apply: false });
      expect(result).toMatchObject({
        mode: 'dry-run',
        scanned: 2,
        toFix: 1,
        fixed: 0,
        byField: { teacherId: 1, branchId: 1, studentIds: 1 },
      });
      expect(await db.collection('classes').find().toArray()).toEqual(before);
    });

    it('ghi thật: đổi chuỗi sang ObjectId, chạy thử lại thì 0', async () => {
      const result = await runFixClassTeacherIds(db, { apply: true });
      expect(result).toMatchObject({ mode: 'apply', toFix: 1, fixed: 1 });
      const legacy = await db.collection('classes').findOne({ _id: legacyId });
      expect(legacy?.teacherId).toBeInstanceOf(ObjectId);
      expect(String(legacy?.teacherId)).toBe(teacher.toHexString());
      expect(legacy?.branchId).toBeInstanceOf(ObjectId);
      expect(legacy?.studentIds[0]).toBeInstanceOf(ObjectId);
      expect((await runFixClassTeacherIds(db, { apply: false })).toFix).toBe(0);
    });
  });

  describe('create-classes-for-manh', () => {
    let db: Db;

    beforeAll(() => {
      db = client.db('manh');
    });

    it('không có giáo viên: không tạo gì', async () => {
      const result = await runCreateClassesForManh(db, { apply: true });
      expect(result).toMatchObject({ teacherFound: false, created: 0 });
      expect(await db.collection('classes').countDocuments()).toBe(0);
    });

    it('chạy thử đếm 2 lớp, không ghi; ghi thật tạo 2; chạy lại không tạo trùng', async () => {
      await db.collection('users').insertOne({
        _id: new ObjectId(),
        email: 'manh@gmail.com',
        name: 'Mạnh',
      });
      await db
        .collection('branches')
        .insertOne({ _id: new ObjectId(), name: 'CS1' });

      const dry = await runCreateClassesForManh(db, { apply: false });
      expect(dry).toMatchObject({
        mode: 'dry-run',
        teacherFound: true,
        branchFound: true,
        toCreate: 2,
        created: 0,
        teacherClasses: 0,
      });
      expect(await db.collection('classes').countDocuments()).toBe(0);

      const applied = await runCreateClassesForManh(db, { apply: true });
      expect(applied).toMatchObject({
        toCreate: 2,
        created: 2,
        teacherClasses: 2,
      });

      const again = await runCreateClassesForManh(db, { apply: true });
      expect(again).toMatchObject({
        alreadyExists: 2,
        toCreate: 0,
        created: 0,
      });
      expect(await db.collection('classes').countDocuments()).toBe(2);
    });
  });

  describe('drop-test-db', () => {
    let appClient: MongoClient;
    let logSpy: jest.SpyInstance;

    const testDbExists = async () =>
      (await client.db().admin().listDatabases()).databases.some(
        (d) => d.name === 'test',
      );

    beforeAll(async () => {
      logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
      appClient = await new MongoClient(mongo.getUri('centerapp')).connect();
    });

    afterAll(async () => {
      await appClient?.close();
      logSpy.mockRestore();
    });

    beforeEach(async () => {
      await client.db('test').collection('stray').insertOne({ x: 1 });
    });

    it('kết nối có database mặc định "test" (URI không ghi tên): từ chối, không xoá', async () => {
      // client nối bằng getUri() không ghi tên database => database mặc định là "test".
      await expect(runDropTestDb(client, { apply: true })).rejects.toThrow(
        'Không xoá',
      );
      expect(await testDbExists()).toBe(true);
    });

    it('chạy thử: báo có "test" nhưng không xoá', async () => {
      const result = await runDropTestDb(appClient, { apply: false });
      expect(result).toEqual({
        mode: 'dry-run',
        existed: true,
        dropped: false,
      });
      expect(await testDbExists()).toBe(true);
    });

    it('"test" có collection của app (users...): từ chối cả chạy thử lẫn --apply', async () => {
      await client.db('test').collection('users').insertOne({ x: 1 });
      try {
        for (const apply of [false, true]) {
          await expect(runDropTestDb(appClient, { apply })).rejects.toThrow(
            'collection của app (users)',
          );
        }
        expect(await testDbExists()).toBe(true);
      } finally {
        await client.db('test').collection('users').drop();
      }
    });

    it('--apply: xoá "test", database của app còn nguyên', async () => {
      await appClient.db('centerapp').collection('users').insertOne({ x: 1 });
      const result = await runDropTestDb(appClient, { apply: true });
      expect(result).toEqual({ mode: 'apply', existed: true, dropped: true });
      expect(await testDbExists()).toBe(false);
      expect(
        await appClient.db('centerapp').collection('users').countDocuments(),
      ).toBe(1);
    });
  });

  describe('backfill-payments.js (tiến trình riêng)', () => {
    const DB = 'paybackfill';
    let db: Db;
    let uri: string;
    const studentId = new ObjectId();
    const branchId = new ObjectId();
    const requestId = new ObjectId();
    const ids = {
      needsBranch: new ObjectId(),
      needsSubject: new ObjectId(),
      unresolvable: new ObjectId(),
    };

    const snapshot = () =>
      db.collection('payments').find().sort({ _id: 1 }).toArray();

    beforeAll(async () => {
      uri = mongo.getUri(DB);
      db = client.db(DB);
      await db
        .collection('users')
        .insertOne({ _id: studentId, name: 'Nguyễn Học Sinh', branchId });
      await db
        .collection('branches')
        .insertOne({ _id: branchId, name: 'Cơ sở Bí Mật' });
      await db
        .collection('studentpaymentrequests')
        .insertOne({ _id: requestId, classSubject: 'Môn Bí Mật' });
      await db.collection('payments').insertMany([
        { _id: ids.needsBranch, studentId, subjectName: 'Toán' },
        { _id: ids.needsSubject, branchId, requestIds: [requestId] },
        { _id: ids.unresolvable, branchId: null, subjectName: null },
      ]);
    });

    const expectNoPersonalData = (out: string) => {
      for (const secret of [
        studentId.toHexString(),
        branchId.toHexString(),
        ...Object.values(ids).map((id) => id.toHexString()),
        'Nguyễn Học Sinh',
        'Cơ sở Bí Mật',
        'Môn Bí Mật',
        '127.0.0.1',
      ]) {
        expect(out).not.toContain(secret);
      }
    };

    it('mặc định chạy thử: in số lượng, không ghi, không in dữ liệu', async () => {
      const before = await snapshot();
      const res = await runNodeScript('backfill-payments.js', [], uri);
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('CHẠY THỬ');
      expect(res.stdout).toContain(
        'Sẽ bổ sung: 2 payment (chi nhánh: 1, môn học: 1)',
      );
      expect(res.stdout).toContain('không đủ dữ liệu để bổ sung: 1');
      expectNoPersonalData(res.stdout + res.stderr);
      expect(await snapshot()).toEqual(before);
    });

    it('--apply thiếu hoặc sai --confirm: từ chối, không ghi', async () => {
      const before = await snapshot();
      for (const args of [
        ['--apply'],
        ['--apply', '--confirm', 'other'],
        ['--apply', '--confirm'],
        ['--confirm', DB],
      ]) {
        const res = await runNodeScript('backfill-payments.js', args, uri);
        if (args.includes('--apply')) {
          expect(res.code).toBe(1);
          expect(res.stderr).toContain(`--apply --confirm ${DB}`);
        } else {
          expect(res.code).toBe(0);
        }
        expectNoPersonalData(res.stdout + res.stderr);
      }
      expect(await snapshot()).toEqual(before);
    });

    it('--apply --confirm đúng tên database: ghi', async () => {
      const res = await runNodeScript(
        'backfill-payments.js',
        ['--apply', '--confirm', DB],
        uri,
      );
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Updated 2/3 payments');
      expectNoPersonalData(res.stdout + res.stderr);
      const byId = async (id: ObjectId) =>
        db.collection('payments').findOne({ _id: id });
      expect(await byId(ids.needsBranch)).toMatchObject({
        branchId,
        branchName: 'Cơ sở Bí Mật',
      });
      expect(await byId(ids.needsSubject)).toMatchObject({
        subjectName: 'Môn Bí Mật',
      });
    });
  });

  describe('deep_backfill_subjects.js (tiến trình riêng)', () => {
    const DB = 'deepsubjects';
    let db: Db;
    let uri: string;
    const classId = new ObjectId();
    const requestId = new ObjectId();
    const paymentId = new ObjectId();
    const noTraceId = new ObjectId();

    beforeAll(async () => {
      uri = mongo.getUri(DB);
      db = client.db(DB);
      await db
        .collection('classes')
        .insertOne({ _id: classId, subject: 'Lý Bí Mật' });
      await db
        .collection('studentpaymentrequests')
        .insertOne({ _id: requestId, classId });
      await db.collection('payments').insertMany([
        {
          _id: paymentId,
          status: 'success',
          subjectName: '',
          requestIds: [requestId],
        },
        { _id: noTraceId, status: 'success' },
      ]);
    });

    it('chạy thử không ghi; sai xác nhận bị từ chối; đúng xác nhận thì ghi', async () => {
      const dry = await runNodeScript('deep_backfill_subjects.js', [], uri);
      expect(dry.code).toBe(0);
      expect(dry.stdout).toContain('Sẽ bổ sung tên môn: 1');
      expect(dry.stdout).toContain('không có yêu cầu thanh toán để lần: 1');
      for (const out of [dry.stdout, dry.stderr]) {
        expect(out).not.toContain('Lý Bí Mật');
        expect(out).not.toContain(paymentId.toHexString());
        expect(out).not.toContain(noTraceId.toHexString());
      }
      expect(
        (await db.collection('payments').findOne({ _id: paymentId }))
          ?.subjectName,
      ).toBe('');

      const refused = await runNodeScript(
        'deep_backfill_subjects.js',
        ['--apply', '--confirm', 'paybackfill'],
        uri,
      );
      expect(refused.code).toBe(1);
      expect(
        (await db.collection('payments').findOne({ _id: paymentId }))
          ?.subjectName,
      ).toBe('');

      const applied = await runNodeScript(
        'deep_backfill_subjects.js',
        ['--apply', '--confirm', DB],
        uri,
      );
      expect(applied.code).toBe(0);
      expect(applied.stdout).toContain('Fixed 1/2 payments');
      expect(
        (await db.collection('payments').findOne({ _id: paymentId }))
          ?.subjectName,
      ).toBe('Lý Bí Mật');
    });
  });

  it('script JS: thiếu MONGODB_URI thì dừng, không kết nối', async () => {
    const res = await runNodeScript('backfill-payments.js', ['--apply'], '');
    expect(res.code).toBe(1);
    expect(res.stderr).toContain('Thiếu MONGODB_URI');
  });

  it('db:indexes: kết nối của script, --check trên DB trống không tạo collection; tạo thật thì có index', async () => {
    const names = async () =>
      (
        await client
          .db('idxcheck')
          .listCollections({}, { nameOnly: true })
          .toArray()
      ).map((c) => c.name);
    const conn = await openIndexConnection(mongo.getUri('idxcheck'));
    try {
      const checked = await syncIndexes(conn, { checkOnly: true, all: true });
      expect(checked.length).toBeGreaterThan(0);
      expect(checked.some((r) => r.missingBefore.length > 0)).toBe(true);
      expect(await names()).toEqual([]);

      await syncIndexes(conn, { checkOnly: false, all: true });
      const userIndexes = await client
        .db('idxcheck')
        .collection('users')
        .indexes();
      expect(userIndexes.length).toBeGreaterThan(1);
      const again = await syncIndexes(conn, { checkOnly: true, all: true });
      expect(again.every((r) => r.missingBefore.length === 0)).toBe(true);
    } finally {
      await conn.close();
    }
  });

  describe('script boot AppModule: khởi động không ghi gì, chạy thử không ghi gì', () => {
    const SCRIPT_ENV_KEYS = [
      'MONGODB_URI',
      'MONGO_AUTO_INDEX',
      'MONGO_AUTO_CREATE',
      'DISABLE_CRON',
      'SEED_PASSWORD',
    ] as const;
    const savedEnv: Partial<Record<string, string | undefined>> = {};
    let logSpy: jest.SpyInstance;
    const REMOTE = 'mongodb+srv://u:S3cr3t-Pa55@cluster0.example.invalid/prod';

    const useDb = (name: string) => {
      process.env.MONGODB_URI = mongo.getUri(name);
      return client.db(name);
    };
    const collectionNames = async (db: Db) =>
      (await db.listCollections({}, { nameOnly: true }).toArray()).map(
        (c) => c.name,
      );
    const printed = () =>
      logSpy.mock.calls.map((args: unknown[]) => args.join(' ')).join('\n');

    beforeAll(() => {
      for (const k of SCRIPT_ENV_KEYS) savedEnv[k] = process.env[k];
      // Bật lại mặc định của app để ca đối chứng thấy được việc tự tạo collection/index.
      delete process.env.MONGO_AUTO_INDEX;
      delete process.env.MONGO_AUTO_CREATE;
      delete process.env.DISABLE_CRON;
      process.env.SEED_PASSWORD = 'E2eSeedPassword99';
      logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    });

    afterAll(() => {
      logSpy.mockRestore();
      for (const k of SCRIPT_ENV_KEYS) {
        if (savedEnv[k] === undefined) delete process.env[k];
        else process.env[k] = savedEnv[k];
      }
    });

    it('đối chứng: boot AppModule bình thường tự tạo collection và index trên database đích', async () => {
      const db = useDb('bootcontrol');
      // Mặc định của app, dù ca này chạy sau createScriptAppContext (đã đặt các biến của script).
      delete process.env.MONGO_AUTO_INDEX;
      delete process.env.MONGO_AUTO_CREATE;
      delete process.env.DISABLE_CRON;
      // abortOnError:false: khởi động lỗi thì ca này đỏ, không process.exit làm sập cả lượt jest;
      // bootClosingConnectionsOnError đóng kết nối đã mở để jest không treo.
      const app = await bootClosingConnectionsOnError(() =>
        NestFactory.createApplicationContext(AppModule, {
          logger: false,
          abortOnError: false,
        }),
      );
      try {
        const conn = app.get<Connection>(getConnectionToken());
        await Promise.all(conn.modelNames().map((n) => conn.model(n).init()));
        const names = await collectionNames(db);
        expect(names).toContain('users');
        const userIndexes = await db.collection('users').indexes();
        expect(userIndexes.length).toBeGreaterThan(1);
      } finally {
        await app.close();
      }
    });

    it('createScriptAppContext: không tạo collection/index, cron thoát ngay', async () => {
      const db = useDb('bootscript');
      const app = await createScriptAppContext();
      try {
        expect(process.env.MONGO_AUTO_INDEX).toBe('false');
        expect(process.env.MONGO_AUTO_CREATE).toBe('false');
        expect(process.env.DISABLE_CRON).toBe('true');
        const conn = app.get<Connection>(getConnectionToken());
        await Promise.all(conn.modelNames().map((n) => conn.model(n).init()));
        expect(await collectionNames(db)).toEqual([]);

        const attendance = app.get(AttendanceService);
        const classes = app.get(ClassesService);
        const scanSpy = jest.spyOn(
          attendance as unknown as {
            runAttendanceScan: () => Promise<unknown>;
          },
          'runAttendanceScan',
        );
        const classModel = (
          classes as unknown as { classModel: { find: () => unknown } }
        ).classModel;
        const findSpy = jest.spyOn(classModel, 'find');
        await attendance.handleScheduledAttendanceScan();
        await classes.handleExpiredClasses();
        expect(scanSpy).not.toHaveBeenCalled();
        expect(findSpy).not.toHaveBeenCalled();
        expect(await collectionNames(db)).toEqual([]);

        // Đối chứng: tắt cờ thì cron chạy thật (DB trống nên không ghi gì).
        process.env.DISABLE_CRON = 'false';
        await classes.handleExpiredClasses();
        expect(findSpy).toHaveBeenCalled();
      } finally {
        process.env.DISABLE_CRON = 'true';
        await app.close();
      }
    });

    it('khởi động lỗi sau khi đã nối DB (thiếu JWT_SECRET): ném lỗi, đóng kết nối, không treo', async () => {
      useDb('bootfailjwt');
      const savedSecret = process.env.JWT_SECRET;
      delete process.env.JWT_SECRET;
      try {
        await expect(createScriptAppContext()).rejects.toThrow('JWT_SECRET');
        const opened = mongoose.connections.filter(
          (c) => c.name === 'bootfailjwt',
        );
        // Đã nối DB trước khi lỗi (ca này mới có nghĩa), và kết nối đó đã đóng.
        expect(opened.length).toBeGreaterThan(0);
        expect(opened.every((c) => c.readyState === 0)).toBe(true);
      } finally {
        process.env.JWT_SECRET = savedSecret;
      }
    });

    it('lỗi lúc khởi động: URI hỏng bị chặn trước khi kết nối; không kết nối được thì lỗi về tay script, không in mật khẩu, không process.exit', async () => {
      const SECRET = 'S3cretBootPw';
      const outSpy = jest.spyOn(process.stdout, 'write');
      const errSpy = jest.spyOn(process.stderr, 'write');
      const errorSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      const warnSpy = jest
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);
      const exitSpy = jest.spyOn(process, 'exit').mockImplementation(((
        code?: number,
      ) => {
        throw new Error(`process.exit(${code})`);
      }) as () => never);
      const allOutput = () =>
        [logSpy, errorSpy, warnSpy, outSpy, errSpy]
          .flatMap((s: jest.SpyInstance) =>
            s.mock.calls.map((args: unknown[]) => args.map(String).join(' ')),
          )
          .join('\n');
      try {
        // ${DB_HOST} chưa đặt bị dotenv-expand thay thành rỗng: còn user:pass@ mà không có máy.
        process.env.MONGODB_URI = `mongodb://admin:${SECRET}@/prod`;
        await expect(createScriptAppContext()).rejects.toThrow(
          'MONGODB_URI không đúng dạng',
        );
        await expect(fixTeacherIds([])).rejects.toThrow(
          'MONGODB_URI không đúng dạng',
        );

        // Đọc được nhưng không kết nối được (cổng 1): báo ngay, không thử lại, lỗi ném lại cho script.
        process.env.MONGODB_URI = `mongodb://admin:${SECRET}@127.0.0.1:1/prod?serverSelectionTimeoutMS=300`;
        const started = Date.now();
        let caught: unknown;
        try {
          await createScriptAppContext();
        } catch (e) {
          caught = e;
        }
        expect(caught).toBeInstanceOf(Error);
        expect(Date.now() - started).toBeLessThan(10_000);
        const line = describeScriptError(caught, process.env.MONGODB_URI);
        expect(line).not.toContain(SECRET);
        expect(line).not.toContain('127.0.0.1');
        expect(exitSpy).not.toHaveBeenCalled();
        expect(allOutput()).toContain('Unable to connect to the database.');
        expect(allOutput()).not.toContain(SECRET);
        expect(allOutput()).not.toContain('127.0.0.1:1');
      } finally {
        for (const s of [outSpy, errSpy, errorSpy, warnSpy, exitSpy]) {
          s.mockRestore();
        }
      }
    });

    it('fix-class-teacher-ids / create-classes-for-manh: chạy thử trên DB trống không tạo gì; --apply sai xác nhận bị từ chối', async () => {
      const db = useDb('mainsdry');
      await fixTeacherIds([]);
      await createClassesForManh([]);
      expect(await collectionNames(db)).toEqual([]);
      await expect(fixTeacherIds(['--apply'])).rejects.toThrow(
        '--apply --confirm mainsdry',
      );
      await expect(
        createClassesForManh(['--apply', '--confirm', 'other']),
      ).rejects.toThrow('--apply --confirm mainsdry');
      expect(await collectionNames(db)).toEqual([]);
    });

    it('fix-class-teacher-ids: --apply --confirm đúng thì ghi', async () => {
      const db = useDb('mainsapply');
      const t = new ObjectId();
      await db.collection('classes').insertOne({ teacherId: t.toHexString() });
      await fixTeacherIds([]);
      expect(typeof (await db.collection('classes').findOne())?.teacherId).toBe(
        'string',
      );
      await fixTeacherIds(['--apply', '--confirm', 'mainsapply']);
      expect((await db.collection('classes').findOne())?.teacherId).toEqual(t);
    });

    describe('seed', () => {
      it('máy khác: từ chối trước khi kết nối', async () => {
        process.env.MONGODB_URI = REMOTE;
        await expect(seed([])).rejects.toThrow('--force-remote');
        process.env.MONGODB_URI = 'mongodb://$MHOST:27017/x';
        await expect(seed([])).rejects.toThrow('chưa thay');
      });

      it('chạy thử: in sẽ tạo gì, không ghi; --apply cần --confirm đúng; ghi thật rồi chạy lại không tạo trùng', async () => {
        const db = useDb('seeddemo');
        logSpy.mockClear();
        await seed([]);
        expect(printed()).toContain(
          'Sẽ tạo: 3 cơ sở (đang có 0), 4/4 tài khoản demo, 3 lớp (đang có 0), 21 buổi học (đang có 0)',
        );
        expect(printed()).toContain('CHẠY THỬ');
        expect(await collectionNames(db)).toEqual([]);

        await expect(seed(['--apply'])).rejects.toThrow(
          'npm run seed -- --apply --confirm seeddemo',
        );
        expect(await collectionNames(db)).toEqual([]);

        logSpy.mockClear();
        await seed(['--apply', '--confirm', 'seeddemo']);
        expect(printed()).toContain('Đã tạo: 3 cơ sở');
        expect(printed()).not.toContain('E2eSeedPassword99');
        expect(await db.collection('branches').countDocuments()).toBe(3);
        expect(await db.collection('users').countDocuments()).toBe(4);
        expect(await db.collection('classes').countDocuments()).toBe(3);
        expect(await db.collection('sessions').countDocuments()).toBe(21);

        await seed(['--apply', '--confirm', 'seeddemo']);
        expect(await db.collection('users').countDocuments()).toBe(4);
        expect(await db.collection('sessions').countDocuments()).toBe(21);
      });

      it('runSeed chạy thử với dữ liệu có sẵn một phần: đếm đúng phần còn thiếu', async () => {
        const db = client.db('seedpartial');
        await db.collection('branches').insertOne({ name: 'CS' });
        await db
          .collection('users')
          .insertOne({ email: 'teacher@example.com', role: 'teacher' });
        const before = await db.collection('users').countDocuments();
        const result = await runSeed(db, { apply: false });
        expect(result).toMatchObject({
          mode: 'dry-run',
          branches: 0,
          users: [
            'admin@example.com',
            'student@example.com',
            'parent@example.com',
          ],
          classes: 3,
          sessions: 21,
        });
        expect(await db.collection('users').countDocuments()).toBe(before);
        expect(await db.collection('classes').countDocuments()).toBe(0);
        await expect(runSeed(db, { apply: true })).rejects.toThrow(
          'passwordHash',
        );
      });
    });

    describe('seed:fresh', () => {
      it('thiếu --confirm-wipe, máy khác, URI còn biến: từ chối trước khi kết nối', async () => {
        useDb('freshguard');
        await expect(seedFresh(['--confirm', 'freshguard'])).rejects.toThrow(
          '--confirm-wipe',
        );
        process.env.MONGODB_URI = REMOTE;
        let message = '';
        try {
          await seedFresh(['--confirm-wipe', '--confirm', 'prod']);
        } catch (e) {
          message = (e as Error).message;
        }
        expect(message).toContain('--force-remote');
        expect(message).not.toContain('S3cr3t-Pa55');
        process.env.MONGODB_URI = 'mongodb://${MHOST}:27017/x';
        await expect(
          seedFresh(['--confirm-wipe', '--confirm', 'x']),
        ).rejects.toThrow('chưa thay');
      });

      it('localhost: --confirm sai thì không xoá; đúng thì xoá và seed lại', async () => {
        const db = useDb('freshdb');
        await db.collection('users').insertOne({ marker: 'keep' });
        await expect(
          seedFresh(['--confirm-wipe', '--confirm', 'wrong']),
        ).rejects.toThrow('--confirm-wipe --confirm freshdb');
        expect(
          await db.collection('users').countDocuments({ marker: 'keep' }),
        ).toBe(1);

        await seedFresh(['--confirm-wipe', '--confirm', 'freshdb']);
        expect(
          await db.collection('users').countDocuments({ marker: 'keep' }),
        ).toBe(0);
        expect(await db.collection('users').countDocuments()).toBeGreaterThan(
          0,
        );
      });
    });
  });
});
