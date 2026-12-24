// SEC-03 (3.2): thu hồi phiên (tokenVersion).
// - Đổi mật khẩu / admin reset / khoá / đăng xuất mọi thiết bị: server trả
//   401 { code: "AUTH_SESSION_REVOKED" } cho mọi token cũ, kể cả refresh token.
// - POST /auth/change-password trả token mới: lưu ngay để máy này không bị đăng xuất.

export const AUTH_SESSION_REVOKED = "AUTH_SESSION_REVOKED";
export const MSG_SESSION_REVOKED =
  "Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại";

export const isSessionRevoked = (error: any): boolean =>
  error?.response?.status === 401 &&
  error?.response?.data?.code === AUTH_SESSION_REVOKED;

export type SessionTokens = { accessToken: string; refreshToken: string };

/** Token mới trong body (change-password); null nếu server cũ không trả. */
export function pickTokens(data: any): SessionTokens | null {
  const a = data?.accessToken;
  const r = data?.refreshToken;
  if (typeof a === "string" && a.length > 0 && typeof r === "string" && r.length > 0) {
    return { accessToken: a, refreshToken: r };
  }
  return null;
}

/**
 * Lưu token mới từ response nếu có. Trả true khi đã lưu.
 * Server cũ không trả token: giữ phiên hiện tại như trước (không thu hồi gì).
 */
export async function saveTokensFromResponse(
  data: any,
  apply: (accessToken: string, refreshToken: string) => Promise<void> | void,
): Promise<boolean> {
  const tokens = pickTokens(data);
  if (!tokens) return false;
  await apply(tokens.accessToken, tokens.refreshToken);
  return true;
}

const bearer = (header: unknown): string | null => {
  if (typeof header !== "string") return null;
  const m = /^Bearer\s+(.+)$/i.exec(header);
  return m ? m[1] : null;
};

/**
 * Xử lý 401 AUTH_SESSION_REVOKED (không thử refresh: refresh token cũng đã bị thu hồi).
 * - "retry": request gửi bằng token cũ trong khi máy đã có token mới (vừa đổi
 *   mật khẩu, request chạy song song) → gửi lại 1 lần bằng token hiện tại.
 * - "expire": token đang dùng đã bị thu hồi → kết thúc phiên.
 */
export function revokedAction(
  usedAuthorization: unknown,
  currentAccessToken: string | null | undefined,
  alreadyRetried: boolean,
): "retry" | "expire" {
  const used = bearer(usedAuthorization);
  if (!alreadyRetried && currentAccessToken && used && used !== currentAccessToken) {
    return "retry";
  }
  return "expire";
}
