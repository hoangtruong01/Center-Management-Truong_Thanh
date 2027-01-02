/**
 * Turns any error (axios, or an Error re-thrown by a store) into a short
 * Vietnamese message for the user. Server messages written in Vietnamese are
 * shown as they are; technical English texts ("Network Error", "Request
 * failed with status code 400", "property x should not exist"…) are replaced
 * by a message that says what to do, or by the screen's own fallback.
 *
 * Pure module (no React Native import) so it can be unit-tested in Node.
 */

export const MSG_OFFLINE =
  "Không kết nối được máy chủ. Vui lòng kiểm tra mạng rồi thử lại.";
export const MSG_TIMEOUT = "Máy chủ phản hồi quá lâu. Vui lòng thử lại.";
export const MSG_SERVER =
  "Máy chủ đang gặp sự cố. Vui lòng thử lại sau ít phút.";
/** Said when it is over: what was sent meanwhile did not reach anyone. */
export const MSG_AFTER_MAINTENANCE =
  "Hệ thống vừa bảo trì nên thao tác này chưa được lưu. Vui lòng làm lại.";
export const MSG_RATE_LIMIT =
  "Bạn thao tác hơi nhanh. Vui lòng đợi một chút rồi thử lại.";
export const MSG_FORBIDDEN = "Bạn không có quyền thực hiện thao tác này.";

// Any Vietnamese letter with a diacritic: the text was written for users.
const VIETNAMESE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

const isUserFacing = (text: unknown): text is string =>
  typeof text === "string" && text.trim() !== "" && VIETNAMESE.test(text);

/** Server message(s) written in Vietnamese, or null. */
export const serverText = (error: any): string | null => {
  const m = error?.response?.data?.message;
  const parts = (Array.isArray(m) ? m : [m]).filter(isUserFacing);
  return parts.length ? parts.join("\n") : null;
};

/**
 * The server's first message (validation errors come as string[]), kept only
 * when written for users in Vietnamese. English texts (class-validator
 * "x must be …", "Forbidden resource", "Request failed with status code …")
 * give null so the caller shows its own message.
 */
export const firstServerText = (error: any): string | null => {
  const m = error?.response?.data?.message;
  const first = (Array.isArray(m) ? m : [m]).find(
    (t): t is string => typeof t === "string" && t.trim() !== "",
  );
  return isUserFacing(first) ? first.trim() : null;
};

/** Machine-readable error code sent by the backend (e.g. "ALREADY_SUBMITTED"). */
export const errorCode = (error: any): string | null => {
  const code = error?.response?.data?.code;
  return typeof code === "string" && code !== "" ? code : null;
};

/**
 * True when the backend reports `code`. Until every endpoint sends codes,
 * `legacyText` matches the old (English) message as a fallback.
 */
export function hasErrorCode(
  error: any,
  code: string,
  legacyText?: RegExp,
): boolean {
  if (errorCode(error) === code) return true;
  if (!legacyText) return false;
  const m = error?.response?.data?.message;
  const texts = (Array.isArray(m) ? m : [m]).filter(
    (t): t is string => typeof t === "string",
  );
  return texts.some((t) => legacyText.test(t));
}

export function friendlyError(error: any, fallback: string): string {
  const status: number = error?.response?.status ?? 0;
  const message: string =
    typeof error?.message === "string" ? error.message : "";

  if (!error?.response) {
    if (error?.code === "ECONNABORTED" || /timeout/i.test(message)) {
      return MSG_TIMEOUT;
    }
    if (
      error?.isAxiosError ||
      error?.request != null ||
      message === "Network Error"
    ) {
      return MSG_OFFLINE;
    }
    // Error thrown by our own code / a store: keep it if written for users.
    return isUserFacing(message) ? message : fallback;
  }

  if (status === 503 && errorCode(error) === "MAINTENANCE") return MSG_AFTER_MAINTENANCE;
  if (status >= 500) return MSG_SERVER;
  if (status === 408) return MSG_TIMEOUT;
  if (status === 429) return MSG_RATE_LIMIT;

  const fromServer = serverText(error);
  if (fromServer) return fromServer;
  if (status === 403) return MSG_FORBIDDEN;
  return fallback;
}
