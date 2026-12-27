/** Đọc phần nội dung của JWT. Chỉ để so và xem hạn, không thay cho việc server kiểm chữ ký. */

interface TokenClaims {
  sub?: unknown;
  iat?: unknown;
  exp?: unknown;
}

/** Token còn ít hơn chừng này thì coi như hết hạn (lệch giờ máy, độ trễ mạng). */
const EXPIRY_MARGIN_MS = 5_000;

function claims(token: string | null): TokenClaims {
  const part = token?.split(".")[1];
  if (!part) return {};
  try {
    return JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))) as TokenClaims;
  } catch {
    return {};
  }
}

/** Mã tài khoản của token; null nếu không đọc được. */
export function tokenAccount(token: string | null): string | null {
  const { sub } = claims(token);
  return typeof sub === "string" ? sub : null;
}

/** Thời điểm cấp (giây); không đọc được thì 0. */
export function tokenIssuedAt(token: string | null): number {
  const { iat } = claims(token);
  return typeof iat === "number" ? iat : 0;
}

export function isTokenExpiring(token: string | null): boolean {
  const { exp } = claims(token);
  return typeof exp === "number" && exp * 1000 - Date.now() < EXPIRY_MARGIN_MS;
}
