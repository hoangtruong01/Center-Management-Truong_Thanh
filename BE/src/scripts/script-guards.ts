/**
 * Lớp chặn dùng chung cho các script ghi hoặc xoá dữ liệu MongoDB.
 *
 * - Script ghi dữ liệu mặc định CHẠY THỬ; chỉ ghi khi có `--apply --confirm <tên database>`.
 * - Script dữ liệu demo (seed, seed:fresh) chỉ chạy trên MongoDB ở máy này (localhost / 127.0.0.1),
 *   trừ khi thêm `--force-remote`; seed:fresh xoá sạch dữ liệu nên cần thêm `--confirm-wipe`.
 * - drop-test-db từ chối khi chính app đang dùng database "test", hoặc "test" có collection của app.
 *
 * Mọi hàm ở đây thuần: không kết nối database, không đọc .env, nên test được.
 * Không bao giờ đưa chuỗi kết nối (có thể chứa mật khẩu) hay tên máy chủ vào thông báo.
 */

export const APPLY_FLAG = '--apply';
export const CONFIRM_FLAG = '--confirm';
export const CONFIRM_WIPE_FLAG = '--confirm-wipe';
export const FORCE_REMOTE_FLAG = '--force-remote';

/** Database driver MongoDB dùng khi URI không ghi tên database. */
export const DEFAULT_MONGO_DB = 'test';

/** Giá trị đứng ngay sau cờ `name`; undefined nếu thiếu hoặc giá trị đó lại là một cờ khác. */
export function flagValue(
  argv: readonly string[],
  name: string,
): string | undefined {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const value = argv[i + 1];
  return value === undefined || value.startsWith('--') ? undefined : value;
}

export interface WriteFlags {
  apply: boolean;
  confirm?: string;
}

export function parseWriteFlags(argv: readonly string[]): WriteFlags {
  return {
    apply: argv.includes(APPLY_FLAG),
    confirm: flagValue(argv, CONFIRM_FLAG),
  };
}

export type WriteMode = 'dry-run' | 'apply';

/**
 * Chế độ chạy của script ghi dữ liệu. Không có `--apply`: chạy thử.
 * Có `--apply` mà `--confirm` không đúng tên database đang kết nối: ném lỗi, không ghi gì.
 */
export function resolveWriteMode(
  flags: WriteFlags,
  dbName: string | undefined,
  command: string,
): WriteMode {
  if (!flags.apply) return 'dry-run';
  if (!dbName || flags.confirm !== dbName) {
    throw new Error(
      `Ghi thật cần xác nhận tên database: ${command} ${APPLY_FLAG} ${CONFIRM_FLAG} ${dbName ?? '<tên database>'}`,
    );
  }
  return 'apply';
}

export interface MongoUriInfo {
  srv: boolean;
  /** Tên máy TCP (chữ thường, đã bỏ cổng và ngoặc IPv6). */
  hosts: string[];
  /** Đường dẫn socket unix (đã giải mã), cùng cách driver nhận ra socket. */
  sockets: string[];
  /** Tên database ghi trong URI; undefined nếu URI không ghi (khi đó driver dùng "test"). */
  dbName?: string;
  /** Tên các tuỳ chọn sau dấu `?`, chữ thường. */
  optionNames: string[];
}

/** Lỗi đọc URI. Thông báo cố định, không chứa URI. */
export class InvalidMongoUriError extends Error {
  constructor() {
    super('MONGODB_URI không đúng dạng mongodb:// hoặc mongodb+srv://');
    this.name = 'InvalidMongoUriError';
  }
}

// Cùng cách tách với driver (mongodb-connection-string-url): user:pass@ rồi danh sách máy.
const MONGO_URI_PATTERN =
  /^(?<protocol>[^/]+):\/\/(?:(?<username>[^:@]*)(?::(?<password>[^@]*))?@)?(?<hosts>(?!:)[^/?@]*)(?<rest>.*)$/s;

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new InvalidMongoUriError();
  }
}

type HostEntry = { socket: string } | { host: string };

function hostOf(entry: string): HostEntry {
  if (!entry) throw new InvalidMongoUriError();
  // Như driver (HostAddress): chỉ khi chuỗi GỐC, chưa giải mã, kết thúc bằng ".sock" (phân biệt hoa thường)
  // mới là socket unix. "db.sock:27017", "x.SOCK", "x%2Esock" đều là máy TCP.
  if (entry.split(' ').join('%20').endsWith('.sock')) {
    return { socket: decode(entry) };
  }
  if (entry.startsWith('[')) {
    const end = entry.indexOf(']');
    if (end < 0) throw new InvalidMongoUriError();
    return { host: entry.slice(1, end).toLowerCase() };
  }
  const decoded = decode(entry);
  const colon = decoded.lastIndexOf(':');
  const host = colon >= 0 ? decoded.slice(0, colon) : decoded;
  if (!host) throw new InvalidMongoUriError();
  return { host: host.toLowerCase() };
}

/** Tách URI MongoDB. Ném InvalidMongoUriError nếu không đọc được. */
export function parseMongoUri(uri: string): MongoUriInfo {
  const trimmed = uri.trim();
  // Driver (WHATWG URL) bỏ hết tab, xuống dòng ở giữa URI: "proxy<tab>Host" thành proxyHost,
  // "x.sock<tab>" thành máy TCP. Không đoán theo driver, coi là URI hỏng.
  for (let i = 0; i < trimmed.length; i++) {
    const c = trimmed.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) throw new InvalidMongoUriError();
  }
  const match = MONGO_URI_PATTERN.exec(trimmed);
  const groups = match?.groups;
  if (!groups) throw new InvalidMongoUriError();
  const protocol = groups.protocol.toLowerCase();
  if (protocol !== 'mongodb' && protocol !== 'mongodb+srv') {
    throw new InvalidMongoUriError();
  }
  const rest = groups.rest ?? '';
  // Phần sau danh sách máy phải là /database hoặc ?tuỳ-chọn. Ví dụ "@" thừa trong mật khẩu chưa mã hoá
  // làm phần này lệch: coi là URI hỏng để không đoán sai máy.
  if (rest && !rest.startsWith('/') && !rest.startsWith('?')) {
    throw new InvalidMongoUriError();
  }
  const q = rest.indexOf('?');
  const pathPart = q >= 0 ? rest.slice(0, q) : rest;
  const query = q >= 0 ? rest.slice(q + 1) : '';
  const rawDb = pathPart.startsWith('/') ? pathPart.slice(1) : '';
  const optionNames = query
    .split('&')
    .filter(Boolean)
    .map((pair) => decode(pair.split('=')[0]).toLowerCase());
  // Không cắt khoảng trắng: driver xét ".sock" trên chuỗi gốc, " localhost" cũng không phải localhost.
  const entries = groups.hosts.split(',').map(hostOf);
  return {
    srv: protocol === 'mongodb+srv',
    hosts: entries.flatMap((e) => ('host' in e ? [e.host] : [])),
    sockets: entries.flatMap((e) => ('socket' in e ? [e.socket] : [])),
    dbName: rawDb ? decode(rawDb) : undefined,
    optionNames,
  };
}

/**
 * Mọi script kiểm URI trước khi kết nối: thiếu hoặc không đọc được thì từ chối.
 * Driver báo URI hỏng kèm nguyên văn URI (có mật khẩu), nên phải chặn trước khi đưa cho driver.
 */
export function assertMongoUriReadable(uri: string | undefined): void {
  if (!uri) throw new Error('Thiếu MONGODB_URI. Không kết nối.');
  parseMongoUri(uri);
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * true khi mọi máy trong URI là máy này: localhost, 127.0.0.1, ::1 hoặc socket unix.
 * mongodb+srv luôn là máy khác (tên DNS). Có `proxyHost` thì "localhost" là máy của proxy, nên coi là máy khác.
 */
export function isLocalMongo(info: MongoUriInfo): boolean {
  if (info.srv) return false;
  if (info.optionNames.includes('proxyhost')) return false;
  return (
    info.hosts.length + info.sockets.length > 0 &&
    info.hosts.every((h) => LOCAL_HOSTS.has(h))
  );
}

/**
 * URI còn tham chiếu biến `${TEN}` hoặc `$TEN`. ConfigModule (expandVariables, dùng dotenv-expand)
 * thay cả hai dạng, còn script đọc .env thô thì không, nên URI script thấy có thể khác URI app dùng.
 * Mật khẩu có ký tự "$" thì mã hoá thành %24.
 */
export function hasUnexpandedVars(uri: string): boolean {
  return /\$(\{[^{}]*\}|[A-Za-z_])/.test(uri);
}

/**
 * Lý do từ chối xoá database "test"; undefined nếu được phép.
 * Từ chối khi app cũng dùng "test": URI không ghi tên database, hoặc ghi "test" (không phân biệt hoa thường).
 */
export function dropTestDbRefusal(uri: string | undefined): string | undefined {
  if (!uri) return 'Thiếu MONGODB_URI trong .env. Không xoá gì.';
  if (hasUnexpandedVars(uri)) {
    return 'MONGODB_URI còn biến ${...} hoặc $TEN chưa thay (mật khẩu có "$" thì ghi %24), không xác định được database của app. Không xoá gì.';
  }
  let info: MongoUriInfo;
  try {
    info = parseMongoUri(uri);
  } catch {
    return `${new InvalidMongoUriError().message}. Không xoá gì.`;
  }
  if (!info.dbName) {
    return 'MONGODB_URI không ghi tên database, nên app đang dùng chính database "test". Không xoá.';
  }
  if (info.dbName.toLowerCase() === DEFAULT_MONGO_DB) {
    return 'Database của app trong MONGODB_URI là "test". Không xoá.';
  }
  return undefined;
}

/**
 * Collection của app. Database "test" có một trong các collection này thì có thể là database thật
 * của một môi trường khác (ví dụ production dùng chung cluster mà URI không ghi tên database).
 */
export const APP_DATA_COLLECTIONS = [
  'users',
  'classes',
  'branches',
  'sessions',
  'payments',
] as const;

/** Các collection của app có trong danh sách `names` (để drop-test-db từ chối). */
export function appDataCollections(names: readonly string[]): string[] {
  return APP_DATA_COLLECTIONS.filter((c) => names.includes(c));
}

/** Bắt buộc cờ `--confirm-wipe` cho script xoá sạch dữ liệu. */
export function assertWipeFlag(command: string, argv: readonly string[]): void {
  if (!argv.includes(CONFIRM_WIPE_FLAG)) {
    throw new Error(
      `${command} XOÁ toàn bộ dữ liệu. Nếu chắc chắn, chạy: ${command} -- ${CONFIRM_WIPE_FLAG} ${CONFIRM_FLAG} <tên database>`,
    );
  }
}

/**
 * Chỉ cho chạy trên MongoDB ở máy này, trừ khi có `--force-remote`.
 * URI thiếu, còn biến `${...}` chưa thay, hoặc không đọc được thì cũng từ chối (không biết máy nào).
 * `action` là việc script làm, ví dụ "xoá dữ liệu", "tạo dữ liệu demo".
 */
export function assertLocalMongoHost(
  command: string,
  argv: readonly string[],
  uri: string | undefined,
  action: string,
): void {
  if (argv.includes(FORCE_REMOTE_FLAG)) return;
  const remoteHint = `Nếu chắc chắn muốn ${action} trên database ở máy khác, thêm ${FORCE_REMOTE_FLAG}.`;
  if (!uri) {
    throw new Error(`${command}: thiếu MONGODB_URI. ${remoteHint}`);
  }
  if (hasUnexpandedVars(uri)) {
    throw new Error(
      `${command}: MONGODB_URI còn biến \${...} hoặc $TEN chưa thay (mật khẩu có "$" thì ghi %24), không xác định được máy chủ. Ghi thẳng URI, hoặc thêm ${FORCE_REMOTE_FLAG} nếu chắc chắn.`,
    );
  }
  let info: MongoUriInfo;
  try {
    info = parseMongoUri(uri);
  } catch {
    throw new Error(
      `${command}: ${new InvalidMongoUriError().message}, không xác định được máy chủ. ${remoteHint}`,
    );
  }
  if (!isLocalMongo(info)) {
    throw new Error(
      `${command} chỉ ${action} trên MongoDB ở máy này (localhost/127.0.0.1), nhưng MONGODB_URI trỏ tới máy khác. ${remoteHint}`,
    );
  }
}

/** Che chuỗi kết nối MongoDB trong thông báo lỗi trước khi in. */
export function redactMongoUri(text: string): string {
  return text.replace(/mongodb(?:\+srv)?:\/\/[^\s'"`]+/gi, 'mongodb://<ẩn>');
}

/** Lỗi mạng/DNS của Node (querySrv ENOTFOUND, connect ECONNREFUSED...): thông báo có tên máy chủ. */
function isNetworkError(err: Error): boolean {
  const e = err as { code?: unknown; syscall?: unknown; hostname?: unknown };
  return (
    typeof e.syscall === 'string' ||
    typeof e.hostname === 'string' ||
    (typeof e.code === 'string' && /^E[A-Z]+$/.test(e.code))
  );
}

/**
 * Dòng lỗi an toàn để in khi script lỗi.
 * - Lỗi của driver/Mongoose (tên bắt đầu bằng "Mongo") và lỗi mạng/DNS: chỉ in tên và mã lỗi. Thông báo của
 *   chúng có thể chứa nguyên chuỗi kết nối (kể cả phần sau dấu nháy), tên máy, hoặc giá trị bị trùng khoá.
 * - Lỗi khác: che chuỗi kết nối, và che nguyên văn URI, mật khẩu trong `uri` nếu biết.
 */
export function describeScriptError(err: unknown, uri?: string): string {
  const name = err instanceof Error ? err.name : '';
  if (err instanceof Error && (/^Mongo/.test(name) || isNetworkError(err))) {
    const code = (err as { code?: unknown }).code;
    const codeText =
      typeof code === 'number' || typeof code === 'string'
        ? ` (mã ${code})`
        : '';
    return `${name}${codeText}. Không in chi tiết vì có thể chứa chuỗi kết nối; kiểm MONGODB_URI và mạng.`;
  }
  let text = String(err instanceof Error ? err.message : err);
  if (uri) {
    text = text.split(uri).join('mongodb://<ẩn>');
    const password = MONGO_URI_PATTERN.exec(uri.trim())?.groups?.password;
    if (password) {
      let decoded = password;
      try {
        decoded = decodeURIComponent(password);
      } catch {
        // giữ nguyên
      }
      for (const secret of new Set([password, decoded])) {
        text = text.split(secret).join('<ẩn>');
      }
    }
  }
  return redactMongoUri(text);
}
