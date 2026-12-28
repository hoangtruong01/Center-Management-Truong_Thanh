import * as fs from 'fs';
import * as path from 'path';
import {
  appDataCollections,
  assertLocalMongoHost,
  assertMongoUriReadable,
  assertWipeFlag,
  describeScriptError,
  dropTestDbRefusal,
  flagValue,
  hasUnexpandedVars,
  isLocalMongo,
  parseMongoUri,
  parseWriteFlags,
  redactMongoUri,
  resolveWriteMode,
} from './script-guards';

const isLocal = (uri: string) => isLocalMongo(parseMongoUri(uri));
const SECRET = 'S3cr3t-Pa55';

describe('script-guards', () => {
  describe('cờ --apply / --confirm', () => {
    it('flagValue bỏ qua giá trị thiếu hoặc là một cờ khác', () => {
      expect(flagValue(['--confirm', 'prod'], '--confirm')).toBe('prod');
      expect(flagValue(['--confirm'], '--confirm')).toBeUndefined();
      expect(flagValue(['--confirm', '--apply'], '--confirm')).toBeUndefined();
      expect(flagValue(['--confirm=prod'], '--confirm')).toBeUndefined();
      expect(flagValue([], '--confirm')).toBeUndefined();
    });

    it('mặc định chạy thử, kể cả khi có --confirm', () => {
      expect(resolveWriteMode(parseWriteFlags([]), 'app', 'x')).toBe('dry-run');
      expect(
        resolveWriteMode(parseWriteFlags(['--confirm', 'app']), 'app', 'x'),
      ).toBe('dry-run');
      // Cờ phải viết đúng chữ thường.
      expect(resolveWriteMode(parseWriteFlags(['--APPLY']), 'app', 'x')).toBe(
        'dry-run',
      );
    });

    it('--apply chỉ ghi khi --confirm đúng tên database đang kết nối', () => {
      expect(
        resolveWriteMode(
          parseWriteFlags(['--apply', '--confirm', 'app']),
          'app',
          'x',
        ),
      ).toBe('apply');
      const refuse = (argv: string[], db: string | undefined) => () =>
        resolveWriteMode(parseWriteFlags(argv), db, 'npm run y');
      expect(refuse(['--apply'], 'app')).toThrow(
        'npm run y --apply --confirm app',
      );
      expect(refuse(['--apply', '--confirm', 'App'], 'app')).toThrow();
      expect(refuse(['--apply', '--confirm', 'other'], 'app')).toThrow();
      expect(refuse(['--apply', '--confirm'], 'app')).toThrow();
      expect(refuse(['--confirm', '--apply', 'app'], 'app')).toThrow();
      expect(refuse(['--apply', '--confirm', 'app'], undefined)).toThrow(
        '<tên database>',
      );
      expect(refuse(['--apply', '--confirm', ''], '')).toThrow();
    });
  });

  describe('parseMongoUri', () => {
    it('đọc tên database, máy, tuỳ chọn', () => {
      expect(
        parseMongoUri(
          `mongodb://u:${SECRET}@localhost:27017/center?authSource=admin`,
        ),
      ).toEqual({
        srv: false,
        hosts: ['localhost'],
        sockets: [],
        dbName: 'center',
        optionNames: ['authsource'],
      });
      expect(
        parseMongoUri(
          'mongodb+srv://u:p@cluster0.abc.mongodb.net/app?retryWrites=true',
        ),
      ).toMatchObject({
        srv: true,
        hosts: ['cluster0.abc.mongodb.net'],
        dbName: 'app',
      });
      expect(parseMongoUri('MONGODB://LocalHost/x').hosts).toEqual([
        'localhost',
      ]);
      expect(parseMongoUri('mongodb://[::1]:27017/x').hosts).toEqual(['::1']);
      expect(parseMongoUri('mongodb://a:1,b:2,c/x').hosts).toEqual([
        'a',
        'b',
        'c',
      ]);
      expect(
        parseMongoUri('mongodb://%2Ftmp%2Fmongodb-27017.sock/x'),
      ).toMatchObject({ hosts: [], sockets: ['/tmp/mongodb-27017.sock'] });
      // Như driver: chỉ chuỗi gốc kết thúc bằng ".sock" (phân biệt hoa thường) mới là socket.
      expect(parseMongoUri('mongodb://db.sock:27017/x')).toMatchObject({
        hosts: ['db.sock'],
        sockets: [],
      });
      expect(parseMongoUri('mongodb://prod.SOCK/x').hosts).toEqual([
        'prod.sock',
      ]);
      expect(parseMongoUri('mongodb://prod%2Esock/x').hosts).toEqual([
        'prod.sock',
      ]);
      expect(parseMongoUri('mongodb://h/my%20db').dbName).toBe('my db');
    });

    it('URI không ghi tên database => dbName undefined (driver dùng "test")', () => {
      for (const uri of [
        'mongodb://localhost:27017',
        'mongodb://localhost:27017/',
        'mongodb://localhost:27017/?replicaSet=rs0',
        'mongodb://localhost:27017?replicaSet=rs0',
        'mongodb+srv://u:p@cluster0.abc.mongodb.net/?retryWrites=true',
      ]) {
        expect(parseMongoUri(uri).dbName).toBeUndefined();
      }
    });

    it('mật khẩu có ký tự lạ vẫn tách đúng máy', () => {
      expect(
        parseMongoUri('mongodb://u:p/a?b:c@remote.example.com/app').hosts,
      ).toEqual(['remote.example.com']);
    });

    it('URI hỏng => lỗi không chứa URI', () => {
      for (const uri of [
        '',
        'localhost:27017/app',
        'postgres://localhost/app',
        'mongodb://',
        'mongodb://:27017/app',
        'mongodb://localhost,/app',
        'mongodb://[::1/app',
        `mongodb://u:${SECRET}@localhost@remote.example.com/app`,
        'mongodb://localhost/%E0%A4%A',
        // Tab / xuống dòng ở giữa: driver bỏ đi rồi đọc khác (proxyHost, máy TCP thay vì socket).
        'mongodb://localhost:27017/db?proxy\tHost=remote.example.com',
        'mongodb://remote.example.com.sock\t/db',
        'mongodb://local\nhost/db',
        'mongodb://localhost/db\r?x=1',
      ]) {
        let message = '';
        try {
          parseMongoUri(uri);
        } catch (e) {
          message = (e as Error).message;
        }
        expect(message).toContain('MONGODB_URI không đúng dạng');
        expect(message).not.toContain(SECRET);
        expect(message).not.toContain('remote.example.com');
      }
    });
  });

  it('assertMongoUriReadable: thiếu hoặc hỏng URI => từ chối trước khi kết nối, không in URI', () => {
    expect(() => assertMongoUriReadable(undefined)).toThrow(
      'Thiếu MONGODB_URI',
    );
    expect(() => assertMongoUriReadable('')).toThrow('Thiếu MONGODB_URI');
    // ${DB_HOST} chưa đặt bị dotenv-expand thay thành rỗng: còn user:pass@ mà không có máy.
    expect(() =>
      assertMongoUriReadable(`mongodb://admin:${SECRET}@/prod`),
    ).toThrow(/^MONGODB_URI không đúng dạng[^]*$/);
    let message = '';
    try {
      assertMongoUriReadable(`mongodb://admin:${SECRET}@/prod`);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).not.toContain(SECRET);
    expect(() =>
      assertMongoUriReadable('mongodb+srv://u:p@cluster0.example.net/app'),
    ).not.toThrow();
  });

  describe('isLocalMongo', () => {
    it('chỉ localhost / 127.0.0.1 / ::1 / socket unix là máy này', () => {
      expect(isLocal('mongodb://localhost:27017/x')).toBe(true);
      expect(isLocal('mongodb://127.0.0.1/x')).toBe(true);
      expect(isLocal('mongodb://[::1]:27017/x')).toBe(true);
      expect(
        isLocal('mongodb://localhost:27017,127.0.0.1:27018/x?replicaSet=rs'),
      ).toBe(true);
      expect(isLocal('mongodb://%2Ftmp%2Fmongodb-27017.sock/x')).toBe(true);
    });

    it('máy khác, srv, trộn máy, proxy => không phải máy này', () => {
      expect(isLocal('mongodb+srv://u:p@cluster0.abc.mongodb.net/x')).toBe(
        false,
      );
      expect(isLocal('mongodb+srv://localhost/x')).toBe(false);
      expect(isLocal('mongodb://10.0.0.5:27017/x')).toBe(false);
      expect(isLocal('mongodb://localhost.example.com/x')).toBe(false);
      expect(isLocal('mongodb://127.0.0.1.nip.io/x')).toBe(false);
      expect(isLocal('mongodb://localhost:27017,db.example.com:27017/x')).toBe(
        false,
      );
      expect(isLocal('mongodb://localhost/x?proxyHost=gw.example.com')).toBe(
        false,
      );
      expect(isLocal('mongodb://localhost/x?PROXYHOST=gw.example.com')).toBe(
        false,
      );
      expect(isLocal('mongodb://localhost:27017@remote.example.com/x')).toBe(
        false,
      );
      // Tên máy kết thúc bằng ".sock" nhưng driver nối qua TCP.
      expect(isLocal('mongodb://db.sock:27017/x')).toBe(false);
      expect(isLocal('mongodb://prod.SOCK/x')).toBe(false);
      expect(isLocal('mongodb://prod%2Esock/x')).toBe(false);
      // Khoảng trắng thuộc về tên máy (không cắt bỏ như trước).
      expect(isLocal('mongodb://evil.example.sock /x')).toBe(false);
      expect(isLocal('mongodb:// localhost/x')).toBe(false);
      expect(
        isLocal('mongodb://%2Ftmp%2Fmongodb-27017.sock,db.example.com/x'),
      ).toBe(false);
    });
  });

  describe('dropTestDbRefusal', () => {
    it('từ chối khi app cũng dùng "test" hoặc không xác định được', () => {
      for (const uri of [
        undefined,
        '',
        'mongodb://localhost:27017',
        'mongodb://localhost:27017/',
        'mongodb://localhost:27017/?authSource=admin',
        'mongodb+srv://u:p@cluster0.abc.mongodb.net/?retryWrites=true',
        'mongodb://localhost/test',
        'mongodb://localhost/TEST?x=1',
        'mongodb://localhost/%74est',
        'mongodb://localhost/${APP_DB}',
        // ConfigModule (dotenv-expand) thay cả $TEN không ngoặc: DB_NAME rỗng => app dùng "test".
        'mongodb://127.0.0.1:27017/$DB_NAME',
        'mongodb://u:pa$Sword@127.0.0.1:27017/center',
        'not-a-uri',
      ]) {
        expect(dropTestDbRefusal(uri)).toEqual(expect.any(String));
      }
    });

    it('cho phép khi URI ghi tên database khác "test"', () => {
      expect(dropTestDbRefusal('mongodb://localhost/center')).toBeUndefined();
      expect(
        dropTestDbRefusal(
          'mongodb+srv://u:p@cluster0.abc.mongodb.net/prod?w=majority',
        ),
      ).toBeUndefined();
      expect(dropTestDbRefusal('mongodb://localhost/tests')).toBeUndefined();
      // "$" đã mã hoá (%24), hoặc không theo sau bởi tên biến.
      expect(
        dropTestDbRefusal('mongodb://u:pa%24Sword@127.0.0.1/center'),
      ).toBeUndefined();
      expect(
        dropTestDbRefusal('mongodb://u:pa$1@127.0.0.1/center'),
      ).toBeUndefined();
    });

    it('lời từ chối không chứa URI', () => {
      for (const uri of [
        `mongodb+srv://u:${SECRET}@cluster0.abc.mongodb.net/`,
        `mongodb+srv://u:${SECRET}@cluster0.abc.mongodb.net/test`,
        `mongodb://u:${SECRET}@h@x/app`,
      ]) {
        const reason = dropTestDbRefusal(uri) ?? '';
        expect(reason).not.toContain(SECRET);
        expect(reason).not.toContain('cluster0');
      }
    });
  });

  it('appDataCollections: nhận ra collection của app', () => {
    expect(appDataCollections(['stray', 'foo'])).toEqual([]);
    expect(appDataCollections(['stray', 'users', 'classes'])).toEqual([
      'users',
      'classes',
    ]);
    expect(appDataCollections(['payments'])).toEqual(['payments']);
  });

  describe('seed / seed:fresh: --confirm-wipe và máy chủ', () => {
    const cmd = 'npm run seed:fresh';
    const assertWipeHostAllowed = (
      c: string,
      argv: string[],
      uri: string | undefined,
    ) => assertLocalMongoHost(c, argv, uri, 'xoá dữ liệu');

    it('thiếu --confirm-wipe => từ chối', () => {
      expect(() => assertWipeFlag(cmd, [])).toThrow('--confirm-wipe');
      expect(() => assertWipeFlag(cmd, ['--confirm', 'app'])).toThrow();
      expect(() => assertWipeFlag(cmd, ['--confirm-wipe=yes'])).toThrow();
      expect(() => assertWipeFlag(cmd, ['--confirm-wipe'])).not.toThrow();
    });

    it('máy này => cho xoá', () => {
      expect(() =>
        assertWipeHostAllowed(cmd, [], 'mongodb://localhost:27017/dev'),
      ).not.toThrow();
      expect(() =>
        assertWipeHostAllowed(cmd, [], 'mongodb://127.0.0.1/dev'),
      ).not.toThrow();
    });

    it('máy khác / thiếu / hỏng URI => từ chối, trừ khi --force-remote', () => {
      for (const uri of [
        `mongodb+srv://u:${SECRET}@cluster0.abc.mongodb.net/prod`,
        'mongodb://10.0.0.5/dev',
        'mongodb://localhost/dev?proxyHost=gw.example.com',
        undefined,
        '',
        'garbage',
        'mongodb://${MHOST}:27017/dev',
        'mongodb://$MHOST:27017/dev',
        'mongodb://db.sock:27017/dev',
      ]) {
        let message = '';
        try {
          assertWipeHostAllowed(cmd, ['--confirm-wipe'], uri);
        } catch (e) {
          message = (e as Error).message;
        }
        expect(message).toContain('--force-remote');
        expect(message).not.toContain(SECRET);
        expect(message).not.toContain('cluster0');
        expect(() =>
          assertWipeHostAllowed(cmd, ['--confirm-wipe', '--force-remote'], uri),
        ).not.toThrow();
      }
    });
  });

  it('hasUnexpandedVars / redactMongoUri', () => {
    expect(hasUnexpandedVars('mongodb://${HOST}/x')).toBe(true);
    expect(hasUnexpandedVars('mongodb://$HOST/x')).toBe(true);
    expect(hasUnexpandedVars('mongodb://h/$_DB')).toBe(true);
    expect(hasUnexpandedVars('mongodb://h/x')).toBe(false);
    expect(hasUnexpandedVars('mongodb://u:p%24x@h/x')).toBe(false);
    expect(hasUnexpandedVars('mongodb://u:p$1@h/x')).toBe(false);
    const text = `connect failed: mongodb+srv://u:${SECRET}@cluster0.abc.mongodb.net/app?x=1 (timeout)`;
    const out = redactMongoUri(text);
    expect(out).not.toContain(SECRET);
    expect(out).toContain('mongodb://<ẩn>');
    expect(out).toContain('(timeout)');
  });

  describe('describeScriptError: không in chuỗi kết nối, mật khẩu', () => {
    it('lỗi driver/Mongoose: chỉ tên và mã', () => {
      const err = Object.assign(
        new Error(
          `Protocol and host list are required in "mongodb://admin:Abc"${SECRET}@/db"`,
        ),
        { name: 'MongoParseError' },
      );
      const out = describeScriptError(err);
      expect(out).toContain('MongoParseError');
      expect(out).not.toContain(SECRET);
      expect(out).not.toContain('admin');
      const dup = Object.assign(
        new Error('E11000 dup key: { email: "a@b.c" }'),
        {
          name: 'MongoServerError',
          code: 11000,
        },
      );
      expect(describeScriptError(dup)).toContain('mã 11000');
      expect(describeScriptError(dup)).not.toContain('a@b.c');
      const sel = Object.assign(
        new Error('connect ECONNREFUSED db.internal:27017'),
        {
          name: 'MongooseServerSelectionError',
        },
      );
      expect(describeScriptError(sel)).not.toContain('db.internal');
    });

    it('lỗi mạng/DNS (Error thường có code/syscall): chỉ tên và mã, không tên máy', () => {
      const srv = Object.assign(
        new Error(
          'querySrv ENOTFOUND _mongodb._tcp.cluster0.secret-host.invalid',
        ),
        {
          code: 'ENOTFOUND',
          syscall: 'querySrv',
          hostname: '_mongodb._tcp.cluster0.secret-host.invalid',
        },
      );
      expect(describeScriptError(srv)).toContain('Error (mã ENOTFOUND)');
      expect(describeScriptError(srv)).not.toContain('secret-host');
      const refused = Object.assign(
        new Error('connect ECONNREFUSED 10.1.2.3:27017'),
        { code: 'ECONNREFUSED' },
      );
      expect(describeScriptError(refused)).not.toContain('10.1.2.3');
    });

    it('lỗi khác: che URI nguyên văn và mật khẩu (kể cả sau dấu nháy)', () => {
      const uri = `mongodb://admin:it's-${SECRET}@db.example.com/app`;
      const out = describeScriptError(
        new Error(`bad "${uri}" and again it's-${SECRET}`),
        uri,
      );
      expect(out).not.toContain(SECRET);
      expect(out).toContain('bad');
      expect(describeScriptError('plain text')).toBe('plain text');
      expect(describeScriptError(new TypeError('x is undefined'))).toBe(
        'x is undefined',
      );
    });
  });

  it('mọi script báo lỗi qua describeScriptError, không in thẳng lỗi kết nối', () => {
    const files = fs
      .readdirSync(__dirname)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'))
      .map((f) => ({
        name: f,
        text: fs.readFileSync(path.join(__dirname, f), 'utf8'),
      }))
      .filter((f) => f.text.includes('main().catch('));
    expect(files.length).toBeGreaterThan(10);
    // Lỗi của driver chứa địa chỉ máy chủ database, có khi cả chuỗi kết nối.
    const unsafe = files.filter(
      (f) => !f.text.split('main().catch(')[1].includes('describeScriptError('),
    );
    expect(unsafe.map((f) => f.name)).toEqual([]);
  });
});
