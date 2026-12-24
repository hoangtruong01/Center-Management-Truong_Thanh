/**
 * Sending a chat message (BE 5ea2eca).
 *
 * The socket is the main path: only the gateway pushes "newMessage" to the
 * receiver. Its ack is { success: true } or { error, code } with code
 * CHAT_INVALID_PAYLOAD | CHAT_RECEIVER_NOT_FOUND | CHAT_RATE_LIMITED |
 * CHAT_UNAUTHORIZED | CHAT_FAILED. A refused message is never shown as sent:
 * the bubble only appears from the server's "messageSent" event (or, on the
 * HTTP fallback, from the reloaded conversation).
 *
 * Each message is sent once. (The app used to send it over the socket AND
 * over HTTP, which saved it twice.)
 */

/** Same limit as the server (content is trimmed there too). */
export const CHAT_MAX_LENGTH = 2000;
/** The counter under the box shows from this length on. */
export const CHAT_COUNTER_FROM = 1800;
export const ACK_TIMEOUT_MS = 10000;

export const MSG_EMPTY = "Nhập nội dung tin nhắn";
export const MSG_TOO_LONG = `Tin nhắn tối đa ${CHAT_MAX_LENGTH} ký tự`;
export const MSG_NOT_IN_CONTACTS = "Người này không còn trong danh bạ của bạn, không gửi được tin nhắn";
export const MSG_RATE_LIMITED = "Bạn gửi quá nhanh, chờ vài giây rồi gửi lại";
export const MSG_INVALID = "Tin nhắn không hợp lệ, kiểm tra lại nội dung";
export const MSG_SESSION = "Phiên đăng nhập đã hết, vui lòng thử lại";
export const MSG_FAILED = "Chưa gửi được tin nhắn, thử lại";
export const MSG_OFFLINE = "Chưa gửi được tin nhắn, kiểm tra mạng rồi thử lại";

export function validateChatText(raw: string): string | null {
  const text = (raw || "").trim();
  if (!text) return MSG_EMPTY;
  if (text.length > CHAT_MAX_LENGTH) return MSG_TOO_LONG;
  return null;
}

/** "1850/2000" once the text is long, else null. */
export function counterText(raw: string): string | null {
  const n = (raw || "").trim().length;
  return n >= CHAT_COUNTER_FROM ? `${n}/${CHAT_MAX_LENGTH}` : null;
}

export function ackErrorMessage(code?: string): string {
  switch (code) {
    case "CHAT_RECEIVER_NOT_FOUND":
      return MSG_NOT_IN_CONTACTS;
    case "CHAT_RATE_LIMITED":
      return MSG_RATE_LIMITED;
    case "CHAT_INVALID_PAYLOAD":
      return MSG_INVALID;
    case "CHAT_UNAUTHORIZED":
      return MSG_SESSION;
    default:
      return MSG_FAILED;
  }
}

export function httpErrorMessage(error: any): string {
  const status = error?.response?.status;
  if (!error?.response) return MSG_OFFLINE;
  if (status === 404) return MSG_NOT_IN_CONTACTS;
  if (status === 400) return MSG_INVALID;
  if (status === 429) return MSG_RATE_LIMITED;
  if (status === 401) return MSG_SESSION;
  return MSG_FAILED;
}

/** Id of a ref that may be populated ({_id}), a raw id, {$oid}, or null. */
export const idOf = (v: any): string =>
  v && typeof v === "object" ? String(v._id ?? v.$oid ?? "") : v ? String(v) : "";

/**
 * Conversation a live message belongs to: "messageSent" (mine) → the
 * receiver; "newMessage" (to me) → the sender.
 */
export function conversationOf(message: any, mine: boolean): string {
  return idOf(mine ? message?.receiverId : message?.senderId);
}

/** Append unless a message with the same _id is already there. */
export function appendUnique<T extends { _id?: any }>(list: T[] | undefined, message: T): T[] {
  const current = list || [];
  const id = idOf(message?._id);
  if (id && current.some((m) => idOf(m?._id) === id)) return current;
  return [...current, message];
}

/**
 * In the conversation with `receiverId`: a message to them (so from me) with
 * this text, saved at or after `sinceMs` (a minute of clock skew allowed).
 */
export function hasSavedCopy(list: any, receiverId: string, content: string, sinceMs: number): boolean {
  return (Array.isArray(list) ? list : []).some(
    (m) =>
      m &&
      idOf(m.receiverId) === String(receiverId) &&
      String(m.content ?? "").trim() === content &&
      new Date(m.createdAt).getTime() >= sinceMs - 60000,
  );
}

export type SendResult =
  | { ok: true; via: "socket" | "http" }
  | { ok: false; error: string; code?: string };

export interface SendDeps {
  isConnected(): boolean;
  /** Resolves with the ack; rejects on timeout or disconnect. */
  emitWithAck(payload: { receiverId: string; content: string }, timeoutMs: number): Promise<any>;
  /** Refresh the access token and reconnect the socket; true when connected again. */
  reconnect(): Promise<boolean>;
  postHttp(payload: { receiverId: string; content: string }): Promise<unknown>;
  /** After a lost ack: is the message on the server already? */
  wasSaved(payload: { receiverId: string; content: string }, sinceMs: number): Promise<boolean>;
  now?(): number;
}

export async function sendChatMessage(receiverId: string, raw: string, deps: SendDeps): Promise<SendResult> {
  const invalid = validateChatText(raw);
  if (invalid) return { ok: false, error: invalid };
  const payload = { receiverId, content: raw.trim() };
  const startedAt = deps.now ? deps.now() : Date.now();

  const viaHttp = async (): Promise<SendResult> => {
    try {
      await deps.postHttp(payload);
      return { ok: true, via: "http" };
    } catch (e) {
      return { ok: false, error: httpErrorMessage(e), code: (e as any)?.response?.data?.code };
    }
  };

  /** One socket attempt; null = the ack was lost (timeout / dropped). */
  const viaSocket = async (): Promise<any | null> => {
    try {
      return await deps.emitWithAck(payload, ACK_TIMEOUT_MS);
    } catch {
      return null;
    }
  };

  if (!deps.isConnected()) return viaHttp();

  let ack = await viaSocket();
  if (ack?.code === "CHAT_UNAUTHORIZED" || (ack === null && !deps.isConnected())) {
    // Token expired: the server drops the socket. New token, reconnect, once.
    const lost = ack === null;
    if (lost && (await safe(() => deps.wasSaved(payload, startedAt)))) return { ok: true, via: "socket" };
    ack = (await deps.reconnect()) ? await viaSocket() : undefined;
    if (ack === undefined) return viaHttp();
  }
  if (ack === null) {
    // Ack lost while still connected: never send a second copy blindly.
    if (await safe(() => deps.wasSaved(payload, startedAt))) return { ok: true, via: "socket" };
    return { ok: false, error: MSG_FAILED };
  }
  if (ack?.success) return { ok: true, via: "socket" };
  return { ok: false, error: ackErrorMessage(ack?.code), code: ack?.code };
}

async function safe(fn: () => Promise<boolean>): Promise<boolean> {
  try {
    return await fn();
  } catch {
    return false;
  }
}
