interface LoginError {
  response?: { status?: number; data?: { code?: string; message?: string | string[] } };
}

const BY_CODE: Record<string, string> = {
  AUTH_INVALID_CREDENTIALS: "Email hoặc mật khẩu không chính xác.",
  AUTH_ACCOUNT_LOCKED: "Tài khoản đã bị khoá. Vui lòng liên hệ trung tâm.",
  AUTH_ACCOUNT_PENDING: "Tài khoản đang chờ trung tâm duyệt.",
};

/** 401 khi đăng nhập: câu báo theo `code`; null nếu không phải 401. */
export function loginRefusedMessage(error: unknown): string | null {
  const res = (error as LoginError | undefined)?.response;
  if (res?.status !== 401) return null;
  const known = BY_CODE[res.data?.code ?? ""];
  if (known) return known;
  // Server chưa có code: câu "User is not active" dùng chung cho bị khoá và chờ duyệt.
  return /not active/i.test(String(res.data?.message ?? ""))
    ? "Tài khoản đã bị khoá hoặc đang chờ duyệt. Vui lòng liên hệ trung tâm."
    : BY_CODE.AUTH_INVALID_CREDENTIALS;
}
