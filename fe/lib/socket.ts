import { io, Socket } from "socket.io-client";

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

class SocketService {
  private socket: Socket | null = null;
  private token: string | null = null;
  /**
   * Listener đăng ký qua subscribe(): giữ lại và tự gắn vào mỗi socket mới, nên
   * component có thể đăng ký trước khi socket được tạo (vd. NotificationCenter
   * mount trước ChatButton) hoặc sau khi socket được tạo lại.
   */
  private persistent = new Map<string, Set<Listener>>();

  connect(token: string) {
    if (this.socket?.connected) {
      return this.socket;
    }

    this.token = token;
    this.socket = io(
      process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000",
      {
        auth: {
          token: token,
        },
        extraHeaders: {
          Authorization: `Bearer ${token}`,
        },
        transports: ["websocket", "polling"],
        forceNew: true,
      },
    );

    for (const [event, listeners] of this.persistent) {
      listeners.forEach((cb) => this.socket?.on(event, cb as never));
    }

    return this.socket;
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
      this.socket.disconnect();
      this.socket = null;
    }
  }

  getSocket() {
    return this.socket;
  }

  isConnected() {
    return this.socket?.connected || false;
  }

  // Chat methods
  sendMessage(receiverId: string, content: string) {
    if (!this.socket) return;

    this.socket.emit("sendMessage", {
      receiverId,
      content,
    });
  }

  joinConversation(otherUserId: string) {
    if (!this.socket) return;

    this.socket.emit("joinConversation", { otherUserId });
  }

  leaveConversation(otherUserId: string) {
    if (!this.socket) return;

    this.socket.emit("leaveConversation", { otherUserId });
  }

  setTyping(receiverId: string, isTyping: boolean) {
    if (!this.socket) return;

    this.socket.emit("typing", { receiverId, isTyping });
  }

  // Event listeners
  onNewMessage(callback: (message: unknown) => void) {
    if (!this.socket) return;
    this.socket.on("newMessage", callback);
  }

  onMessageSent(callback: (message: unknown) => void) {
    if (!this.socket) return;
    this.socket.on("messageSent", callback);
  }

  onUserTyping(
    callback: (data: {
      userId: string;
      userName: string;
      isTyping: boolean;
    }) => void,
  ) {
    if (!this.socket) return;
    this.socket.on("userTyping", callback);
  }

  onUserOnline(callback: (data: { userId: string; name: string }) => void) {
    if (!this.socket) return;
    this.socket.on("userOnline", callback);
  }

  onUserOffline(callback: (data: { userId: string }) => void) {
    if (!this.socket) return;
    this.socket.on("userOffline", callback);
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
    if (!this.socket) return;
    this.socket.on("paymentStatusUpdated", callback);
  }

  // Remove listeners
  off(event: string, callback?: (...args: unknown[]) => void) {
    if (!this.socket) return;
    this.socket.off(event, callback);
  }
}

export const socketService = new SocketService();
export default socketService;
