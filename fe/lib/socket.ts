import { io, Socket } from "socket.io-client";
import {
  expireSession,
  getAccessToken,
  onAccessTokenRefreshed,
  refreshSession,
} from "./api";

type Listener = (...args: never[]) => void;

/** Thông báo mới từ BE (sự kiện "notification:new"). userId null = thông báo chung. */
export interface NotificationRealtimePayload {
  _id: string;
  title: string;
  body: string;
  type?: string;
  userId: string | null;
  studentId?: string;
  read: boolean;
  createdAt: string;
}

export const NOTIFICATION_NEW_EVENT = "notification:new";

/** Mã lỗi trong ack của gateway chat (BE chat.gateway.ts CHAT_WS_ERROR). */
export const CHAT_WS_ERROR = {
  UNAUTHORIZED: "CHAT_UNAUTHORIZED",
  INVALID: "CHAT_INVALID_PAYLOAD",
  NOT_FOUND: "CHAT_RECEIVER_NOT_FOUND",
  RATE_LIMITED: "CHAT_RATE_LIMITED",
  FAILED: "CHAT_FAILED",
  /** Mã phía web: chưa có kết nối socket để gửi (nơi gọi có thể gửi qua REST). */
  OFFLINE: "CHAT_OFFLINE",
} as const;

export const CHAT_ERROR_TEXT: Record<string, string> = {
  [CHAT_WS_ERROR.INVALID]: "Tin nhắn không hợp lệ",
  [CHAT_WS_ERROR.NOT_FOUND]: "Không gửi được cho người này",
  [CHAT_WS_ERROR.RATE_LIMITED]: "Bạn gửi quá nhanh, thử lại sau ít giây",
  [CHAT_WS_ERROR.UNAUTHORIZED]: "Phiên đăng nhập đã hết hạn, vui lòng thử lại",
  [CHAT_WS_ERROR.FAILED]: "Chưa gửi được tin nhắn",
  [CHAT_WS_ERROR.OFFLINE]: "Mất kết nối, chưa gửi được tin nhắn",
};

export class ChatSendError extends Error {
  constructor(readonly code: string) {
    super(CHAT_ERROR_TEXT[code] ?? CHAT_ERROR_TEXT[CHAT_WS_ERROR.FAILED]);
    this.name = "ChatSendError";
  }
}

type ChatAck = { success: true } | { error?: string; code?: string };
type SendResult = { ok: true } | { ok: false; code: string };

/** Chờ ack của server tối đa chừng này. */
const ACK_TIMEOUT_MS = 10_000;
/** Chờ kết nối (lại) tối đa chừng này trước khi báo mất kết nối. */
const CONNECT_WAIT_MS = 5_000;
/** Server ngắt rồi tự xác thực lại: tối đa chừng này lần liên tiếp. */
const MAX_REAUTH_ATTEMPTS = 3;
/** Kết nối sống quá chừng này mới coi là ổn định và đếm lại số lần thử từ đầu. */
const STABLE_CONNECTION_MS = 60_000;
/** Token còn ít hơn chừng này thì coi như hết hạn (lệch giờ máy, độ trễ mạng). */
const TOKEN_EXPIRY_MARGIN_MS = 5_000;

/** Thời điểm hết hạn (ms) đọc từ JWT; không đọc được thì null. */
function tokenExpiresAt(token: string | null): number | null {
  if (!token) return null;
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
}

function isExpiring(token: string | null): boolean {
  const exp = tokenExpiresAt(token);
  return exp !== null && exp - Date.now() < TOKEN_EXPIRY_MARGIN_MS;
}

class SocketService {
  private socket: Socket | null = null;
  /** Token sẽ dùng cho lần bắt tay (handshake) kế tiếp. */
  private token: string | null = null;
  /** Token của kết nối đang mở: server ngắt khi token này hết hạn. */
  private sessionToken: string | null = null;
  private connectedAt = 0;
  private reauthAttempts = 0;
  private reauthing: Promise<boolean> | null = null;
  private lastDisconnectReason: string | null = null;
  /**
   * Listener đăng ký qua subscribe(): giữ lại và tự gắn vào mỗi socket mới, nên
   * component có thể đăng ký trước khi socket được tạo (vd. NotificationCenter
   * mount trước ChatButton) hoặc sau khi socket được tạo lại.
   */
  private persistent = new Map<string, Set<Listener>>();

  constructor() {
    // Mỗi lần api.ts refresh token: dùng token mới cho lần kết nối (lại) sau.
    onAccessTokenRefreshed((accessToken) => this.updateToken(accessToken));
  }

  connect(token: string) {
    if (this.socket) {
      // Dùng lại socket cũ (giữ listener, phòng), chỉ cập nhật token.
      this.updateToken(token);
      if (!this.socket.active) this.socket.connect();
      return this.socket;
    }

    this.token = token;
    this.reauthAttempts = 0;
    const socket = io(process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000", {
      // Token gửi qua auth (không dùng extraHeaders: header cố định lúc tạo, không đổi được).
      auth: { token },
      transports: ["websocket", "polling"],
      forceNew: true,
    });
    this.socket = socket;

    socket.on("connect", () => {
      this.connectedAt = Date.now();
      this.sessionToken = this.token;
    });
    socket.on("disconnect", (reason) => this.handleDisconnect(socket, reason));

    for (const [event, listeners] of this.persistent) {
      listeners.forEach((cb) => socket.on(event, cb as never));
    }

    return socket;
  }

  /** Token mới cho lần bắt tay sau. Kết nối đang mở vẫn dùng token cũ đến khi nối lại. */
  updateToken(token: string) {
    this.token = token;
    if (this.socket) this.socket.auth = { token };
  }

  /**
   * Server chủ động ngắt ("io server disconnect"): token của kết nối hết hạn, tài khoản
   * bị khoá, hoặc bắt tay bị từ chối. socket.io không tự nối lại trong trường hợp này,
   * nên lấy token mới rồi nối lại; giới hạn số lần để không lặp vô hạn.
   */
  private handleDisconnect(socket: Socket, reason: string) {
    this.lastDisconnectReason = reason;
    if (this.socket !== socket || reason !== "io server disconnect") return;
    if (this.connectedAt && Date.now() - this.connectedAt > STABLE_CONNECTION_MS) {
      this.reauthAttempts = 0;
    }
    this.connectedAt = 0;
    if (this.reauthAttempts >= MAX_REAUTH_ATTEMPTS) return;
    this.reauthAttempts += 1;
    void this.reconnectFresh();
  }

  /** Token còn hạn: dùng token đang có nếu khác token vừa bị từ chối, không thì refresh. */
  private async freshToken(rejected: string | null): Promise<string> {
    const current = getAccessToken();
    if (current && current !== rejected && !isExpiring(current)) return current;
    return refreshSession();
  }

  /** Nối lại bằng token còn hạn. Refresh thất bại thì về đăng nhập. Gọi trùng thì dùng chung. */
  private reconnectFresh(): Promise<boolean> {
    if (!this.reauthing) {
      const socket = this.socket;
      this.reauthing = (async () => {
        if (!socket) return false;
        let token: string;
        try {
          token = await this.freshToken(this.sessionToken);
        } catch {
          if (this.socket === socket) expireSession();
          return false;
        }
        // Đã đăng xuất hoặc tạo socket khác trong lúc chờ.
        if (this.socket !== socket) return false;
        this.updateToken(token);
        if (socket.connected) socket.disconnect();
        socket.connect();
        return this.waitForConnect(socket);
      })().finally(() => {
        this.reauthing = null;
      });
    }
    return this.reauthing;
  }

  private waitForConnect(socket: Socket, ms = CONNECT_WAIT_MS): Promise<boolean> {
    if (socket.connected) return Promise.resolve(true);
    return new Promise((resolve) => {
      const done = (ok: boolean) => {
        clearTimeout(timer);
        socket.off("connect", onConnect);
        resolve(ok);
      };
      const onConnect = () => done(true);
      const timer = setTimeout(() => done(socket.connected), ms);
      socket.on("connect", onConnect);
    });
  }

  /**
   * Socket sẵn sàng gửi: đang kết nối và token của kết nối còn hạn. `forceFresh`: nối lại
   * bằng token mới dù đang kết nối (sau khi server báo CHAT_UNAUTHORIZED).
   */
  private async ensureReady(forceFresh = false): Promise<Socket | null> {
    const socket = this.socket;
    if (!socket) return null;
    if (this.reauthing) await this.reauthing;
    const needsFresh =
      forceFresh ||
      !socket.active ||
      (socket.connected && isExpiring(this.sessionToken));
    if (needsFresh) {
      await this.reconnectFresh();
    } else if (!socket.connected) {
      await this.waitForConnect(socket);
    }
    return this.socket === socket && socket.connected ? socket : null;
  }

  private async emitSend(
    socket: Socket,
    receiverId: string,
    content: string,
  ): Promise<SendResult> {
    try {
      const ack = (await socket
        .timeout(ACK_TIMEOUT_MS)
        .emitWithAck("sendMessage", { receiverId, content })) as ChatAck | undefined;
      if (ack && "success" in ack && ack.success) return { ok: true };
      const code = ack && "code" in ack && ack.code ? ack.code : CHAT_WS_ERROR.FAILED;
      return { ok: false, code };
    } catch {
      // Server ngắt kết nối trước khi kịp trả ack: token của kết nối đã hết hạn.
      if (!socket.connected && this.lastDisconnectReason === "io server disconnect") {
        return { ok: false, code: CHAT_WS_ERROR.UNAUTHORIZED };
      }
      // Quá thời gian hoặc rớt mạng: không gửi lại để tránh tin trùng.
      return { ok: false, code: CHAT_WS_ERROR.FAILED };
    }
  }

  /** Đăng ký lắng nghe bền vững; trả về hàm huỷ đăng ký. */
  subscribe<T extends Listener>(event: string, callback: T): () => void {
    let set = this.persistent.get(event);
    if (!set) {
      set = new Set();
      this.persistent.set(event, set);
    }
    set.add(callback);
    this.socket?.on(event, callback as never);
    return () => {
      this.persistent.get(event)?.delete(callback);
      this.socket?.off(event, callback as never);
    };
  }

  disconnect() {
    if (this.socket) {
      const socket = this.socket;
      this.socket = null;
      socket.disconnect();
    }
    this.token = null;
    this.sessionToken = null;
    this.connectedAt = 0;
    this.reauthAttempts = 0;
  }

  getSocket() {
    return this.socket;
  }

  isConnected() {
    return this.socket?.connected || false;
  }

  // Chat methods

  /**
   * Gửi tin qua socket và chờ ack. Thành công: tin về qua sự kiện "messageSent".
   * Lỗi: ném ChatSendError (message là câu tiếng Việt). CHAT_UNAUTHORIZED thì tự lấy token
   * mới, nối lại rồi gửi lại đúng 1 lần. Không có kết nối thì ném mã CHAT_OFFLINE.
   */
  async sendMessage(receiverId: string, content: string): Promise<void> {
    const socket = await this.ensureReady();
    if (!socket) throw new ChatSendError(CHAT_WS_ERROR.OFFLINE);

    const first = await this.emitSend(socket, receiverId, content);
    if (first.ok) return;
    if (first.code !== CHAT_WS_ERROR.UNAUTHORIZED) {
      throw new ChatSendError(first.code);
    }

    const retrySocket = await this.ensureReady(socket.connected);
    if (!retrySocket) throw new ChatSendError(CHAT_WS_ERROR.UNAUTHORIZED);
    const second = await this.emitSend(retrySocket, receiverId, content);
    if (!second.ok) throw new ChatSendError(second.code);
  }

  joinConversation(otherUserId: string) {
    if (!this.socket?.connected) return;

    this.socket.emit("joinConversation", { otherUserId });
  }

  leaveConversation(otherUserId: string) {
    if (!this.socket?.connected) return;

    this.socket.emit("leaveConversation", { otherUserId });
  }

  setTyping(receiverId: string, isTyping: boolean) {
    if (!this.socket?.connected) return;

    this.socket.emit("typing", { receiverId, isTyping });
  }

  onPaymentStatusUpdated(
    callback: (data: {
      paymentId: string;
      status: string;
      method: string;
      studentId?: string;
      paidBy?: string;
      requestIds: string[];
      paidAt?: string;
      updatedAt?: string;
    }) => void,
  ) {
    return this.subscribe("paymentStatusUpdated", callback);
  }
}

export const socketService = new SocketService();
export default socketService;
