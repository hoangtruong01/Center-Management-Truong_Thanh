/**
 * Kiểm khoá ký JWT lúc khởi động (SEC). Chỉ áp khi NODE_ENV=production:
 * - Khoá còn là giá trị mẫu ("change-me…" trong .env.example) hoặc access trùng refresh
 *   => dừng server: token ký bằng khoá mẫu ai cũng giả được.
 * - Khoá ngắn hơn 32 ký tự => chỉ cảnh báo (không làm sập server đang chạy với khoá cũ).
 * Không bao giờ ghi giá trị khoá ra log, chỉ ghi tên biến.
 */
export const JWT_SECRET_MIN_LENGTH = 32;
const PLACEHOLDER_PREFIX = 'change-me';

export interface JwtSecretsEnv {
  NODE_ENV?: string;
  JWT_SECRET?: string;
  REFRESH_JWT_SECRET?: string;
}

export function checkJwtSecrets(
  env: JwtSecretsEnv,
  warn: (message: string) => void,
): void {
  if (env.NODE_ENV !== 'production') return;

  const secrets = [
    ['JWT_SECRET', env.JWT_SECRET],
    ['REFRESH_JWT_SECRET', env.REFRESH_JWT_SECRET],
  ] as const;

  for (const [name, value] of secrets) {
    if (value && value.trim().toLowerCase().startsWith(PLACEHOLDER_PREFIX)) {
      throw new Error(
        `${name} đang là giá trị mẫu. Đặt chuỗi ngẫu nhiên dài (vd. openssl rand -base64 48) trước khi chạy production.`,
      );
    }
  }
  if (env.JWT_SECRET && env.JWT_SECRET === env.REFRESH_JWT_SECRET) {
    throw new Error('JWT_SECRET và REFRESH_JWT_SECRET phải khác nhau.');
  }
  for (const [name, value] of secrets) {
    if (value && value.length < JWT_SECRET_MIN_LENGTH) {
      warn(
        `${name} ngắn hơn ${JWT_SECRET_MIN_LENGTH} ký tự. Nên thay bằng chuỗi ngẫu nhiên dài hơn (đổi khoá sẽ đăng xuất mọi người).`,
      );
    }
  }
}
