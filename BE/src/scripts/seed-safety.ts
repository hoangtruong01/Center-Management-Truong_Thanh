/**
 * Quy tắc an toàn dùng chung cho các script seed.
 * - Seed dữ liệu demo không bao giờ chạy trên production.
 * - Không dùng mật khẩu cố định: lấy từ biến môi trường, không có thì sinh ngẫu nhiên và in 1 lần.
 * - Script xoá dữ liệu phải gõ đúng tên database (--confirm <tên database>).
 */
import { randomBytes } from 'crypto';

export const MIN_SEED_PASSWORD_LENGTH = 8;

export interface SeedPassword {
  password: string;
  /** true: sinh ngẫu nhiên, phải in ra cho người chạy (chỉ 1 lần). */
  generated: boolean;
}

/** Mật khẩu ngẫu nhiên 16 ký tự, chỉ gồm chữ và số để dễ gõ lại. */
export function generatePassword(length = 16): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

/**
 * Lấy mật khẩu từ biến môi trường `envName`; không có thì sinh ngẫu nhiên.
 * Ném lỗi nếu biến có nhưng quá ngắn hoặc là mật khẩu mặc định cũ "123456".
 */
export function resolveSeedPassword(
  envName: string,
  env: NodeJS.ProcessEnv = process.env,
): SeedPassword {
  const fromEnv = env[envName]?.trim();
  if (fromEnv) {
    if (fromEnv.length < MIN_SEED_PASSWORD_LENGTH || fromEnv === '123456') {
      throw new Error(
        `${envName} phải có ít nhất ${MIN_SEED_PASSWORD_LENGTH} ký tự và không dùng mật khẩu mặc định cũ.`,
      );
    }
    return { password: fromEnv, generated: false };
  }
  return { password: generatePassword(), generated: true };
}

/** Dừng nếu đang ở production (seed dữ liệu demo). */
export function assertNotProduction(
  scriptName: string,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (env.NODE_ENV === 'production') {
    throw new Error(
      `${scriptName} tạo dữ liệu demo nên không chạy khi NODE_ENV=production. ` +
        'Database thật chỉ tạo tài khoản quản trị đầu tiên bằng `npm run seed:admin`.',
    );
  }
}

/** Giá trị sau cờ `--confirm` trong argv (undefined nếu không có). */
export function confirmArg(argv: string[] = process.argv): string | undefined {
  const i = argv.indexOf('--confirm');
  return i >= 0 ? argv[i + 1] : undefined;
}

/** Dòng in mật khẩu cho người chạy seed. */
export function describeSeedPassword(
  seed: SeedPassword,
  envName: string,
): string {
  return seed.generated
    ? `Mật khẩu (sinh ngẫu nhiên, CHỈ IN 1 LẦN, lưu lại ngay): ${seed.password}`
    : `Mật khẩu: giá trị trong biến ${envName}`;
}
