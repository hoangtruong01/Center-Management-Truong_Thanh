/**
 * DAT-09: ghi lỗi ra console mà KHÔNG in object dữ liệu.
 * Lỗi axios chứa cả header Authorization (token) và dữ liệu trả về (thông tin cá nhân),
 * nên chỉ giữ phần tóm tắt: HTTP status, mã lỗi, message. Object khác in thành "[dữ liệu]".
 *
 * Dùng thay cho console.error / console.warn (ESLint chặn mọi lệnh in log khác).
 */

type Summary = string | number | boolean | null | undefined;

function summarize(value: unknown): Summary {
  if (value === null || value === undefined) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "object") {
    const v = value as {
      message?: unknown;
      code?: unknown;
      response?: { status?: unknown; data?: { code?: unknown; message?: unknown } };
    };
    const status = v.response?.status;
    const serverCode = v.response?.data?.code;
    const serverMessage = v.response?.data?.message;
    const parts = [
      typeof status === "number" ? `HTTP ${status}` : null,
      typeof serverCode === "string" ? serverCode : typeof v.code === "string" ? v.code : null,
      typeof serverMessage === "string"
        ? serverMessage
        : typeof v.message === "string"
          ? v.message
          : null,
    ].filter(Boolean);
    return parts.length ? parts.join(" · ") : "[dữ liệu]";
  }
  return String(value);
}

export function logError(...args: unknown[]): void {
  console.error(...args.map(summarize));
}

export function logWarn(...args: unknown[]): void {
  console.warn(...args.map(summarize));
}
