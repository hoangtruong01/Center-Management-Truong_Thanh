import { create } from "zustand";
import { AxiosError } from "axios";
import { api } from "../api";
import socketService, {
  CHAT_ERROR_TEXT,
  CHAT_WS_ERROR,
  ChatSendError,
} from "../socket";

interface Message {
  _id: string;
  senderId: {
    _id: string;
    name: string;
    role: string;
  };
  receiverId: {
    _id: string;
    name: string;
    role: string;
  };
  content: string;
  createdAt: string;
  isRead?: boolean;
}

interface Conversation {
  _id: string;
  otherUser: {
    _id: string;
    name: string;
    role: string;
  };
  lastMessage: Message;
  unreadCount: number;
}

interface ChatUser {
  _id: string;
  name: string;
  role: string;
  isOnline?: boolean;
}

interface ChatState {
  conversations: Conversation[];
  messages: { [conversationId: string]: Message[] };
  currentConversation: string | null;
  availableUsers: ChatUser[];
  onlineUsers: string[];
  typingUsers: { [userId: string]: boolean };
  isLoading: boolean;
  error: string | null;

  // Actions
  fetchConversations: () => Promise<void>;
  fetchMessages: (otherUserId: string) => Promise<void>;
  sendMessage: (receiverId: string, content: string) => Promise<void>;
  setCurrentConversation: (conversationId: string | null) => void;
  fetchAvailableUsers: () => Promise<void>;
  /** otherUserId: người còn lại trong cuộc trò chuyện chứa tin này. */
  addMessage: (otherUserId: string, message: Message) => void;
  clearError: () => void;
  setUserTyping: (userId: string, isTyping: boolean) => void;
  setUserOnline: (userId: string, isOnline: boolean) => void;
  initializeSocket: (token: string) => void;
  disconnectSocket: () => void;
}

interface ApiErrorShape {
  message?: string;
}

/** Giới hạn độ dài tin nhắn, khớp BE (CHAT_MESSAGE_MAX_LENGTH). */
export const CHAT_MESSAGE_MAX_LENGTH = 2000;

/** Huỷ các listener chat đã đăng ký, để gọi initializeSocket nhiều lần không bị trùng. */
let unsubscribeChatEvents: (() => void) | null = null;

/** Câu lỗi tiếng Việt cho lần gửi dự phòng qua REST POST /chat/messages. */
function restSendErrorText(error: unknown): string {
  const status = (error as AxiosError)?.response?.status;
  if (status === 400) return CHAT_ERROR_TEXT[CHAT_WS_ERROR.INVALID];
  if (status === 404) return CHAT_ERROR_TEXT[CHAT_WS_ERROR.NOT_FOUND];
  if (status === 429) return CHAT_ERROR_TEXT[CHAT_WS_ERROR.RATE_LIMITED];
  return CHAT_ERROR_TEXT[CHAT_WS_ERROR.FAILED];
}

const isMessagePayload = (value: unknown): value is Message => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<Message>;
  return (
    typeof candidate._id === "string" &&
    typeof candidate.content === "string" &&
    typeof candidate.createdAt === "string" &&
    typeof candidate.senderId?._id === "string" &&
    typeof candidate.receiverId?._id === "string"
  );
};

export const useChatStore = create<ChatState>((set, get) => ({
  conversations: [],
  messages: {},
  currentConversation: null,
  availableUsers: [],
  onlineUsers: [],
  typingUsers: {},
  isLoading: false,
  error: null,

  fetchConversations: async () => {
    try {
      set({ isLoading: true, error: null });
      const response = await api.get("/chat/conversations");
      set({ conversations: response.data, isLoading: false });
    } catch (error: unknown) {
      const message =
        (error as ApiErrorShape).message || "Không thể tải cuộc trò chuyện";
      set({ error: message, isLoading: false });
    }
  },

  fetchMessages: async (otherUserId: string) => {
    try {
      set({ isLoading: true, error: null });
      const response = await api.get(`/chat/messages?with=${otherUserId}`);
      const messages = response.data;

      set((state) => ({
        messages: {
          ...state.messages,
          [otherUserId]: messages,
        },
        isLoading: false,
      }));
    } catch (error: unknown) {
      const message =
        (error as ApiErrorShape).message || "Không thể tải tin nhắn";
      set({ error: message, isLoading: false });
    }
  },

  /**
   * Gửi qua socket và chờ ack; tin chỉ hiện khi server xác nhận (sự kiện "messageSent").
   * Không có kết nối socket thì gửi qua REST rồi tải lại hội thoại.
   * Lỗi: đặt `error` (tiếng Việt) và ném lại để ô nhập giữ nguyên nội dung.
   */
  sendMessage: async (receiverId: string, content: string) => {
    set({ error: null });
    try {
      await socketService.sendMessage(receiverId, content);
      return;
    } catch (error: unknown) {
      const offline =
        error instanceof ChatSendError && error.code === CHAT_WS_ERROR.OFFLINE;
      if (!offline) {
        const message =
          error instanceof ChatSendError
            ? error.message
            : CHAT_ERROR_TEXT[CHAT_WS_ERROR.FAILED];
        set({ error: message });
        // Quá thời gian chờ ack: tin có thể đã lưu, tải lại để danh sách khớp server.
        if (
          error instanceof ChatSendError &&
          error.code === CHAT_WS_ERROR.FAILED
        ) {
          void get().fetchMessages(receiverId);
        }
        throw error;
      }
    }

    try {
      await api.post("/chat/messages", { receiverId, content });
    } catch (error: unknown) {
      const message = restSendErrorText(error);
      set({ error: message });
      throw new Error(message);
    }
    await get().fetchMessages(receiverId);
    void get().fetchConversations();
  },

  setCurrentConversation: (conversationId: string | null) => {
    const state = get();

    // Leave previous conversation
    if (state.currentConversation) {
      socketService.leaveConversation(state.currentConversation);
    }

    // Join new conversation
    if (conversationId) {
      socketService.joinConversation(conversationId);
    }

    set({ currentConversation: conversationId });
  },

  fetchAvailableUsers: async () => {
    try {
      set({ isLoading: true, error: null });
      const response = await api.get("/chat/available-users");
      const users = (response.data as ChatUser[]).map((user) => ({
        ...user,
        isOnline: get().onlineUsers.includes(user._id),
      }));
      set({ availableUsers: users, isLoading: false });
    } catch (error: unknown) {
      const message =
        (error as ApiErrorShape).message || "Không thể tải người dùng";
      set({ error: message, isLoading: false });
    }
  },

  addMessage: (otherUserId: string, message: Message) => {
    set((state) => {
      const list = state.messages[otherUserId] || [];
      // Tin đã có (vd. vừa tải lại hội thoại) thì không thêm lần nữa.
      if (list.some((m) => m._id === message._id)) return {};
      return {
        messages: { ...state.messages, [otherUserId]: [...list, message] },
      };
    });

    // Update conversation list
    void get().fetchConversations();
  },

  clearError: () => set({ error: null }),

  setUserTyping: (userId: string, isTyping: boolean) => {
    set((state) => ({
      typingUsers: {
        ...state.typingUsers,
        [userId]: isTyping,
      },
    }));
  },

  setUserOnline: (userId: string, isOnline: boolean) => {
    set((state) => {
      const onlineUsers = isOnline
        ? [...state.onlineUsers.filter((id) => id !== userId), userId]
        : state.onlineUsers.filter((id) => id !== userId);

      const availableUsers = state.availableUsers.map((user) =>
        user._id === userId ? { ...user, isOnline } : user,
      );

      return { onlineUsers, availableUsers };
    });
  },

  initializeSocket: (token: string) => {
    socketService.connect(token);
    if (unsubscribeChatEvents) return;

    const offs = [
      // Tin người khác gửi cho mình: hội thoại với người gửi.
      socketService.subscribe("newMessage", (message: unknown) => {
        if (isMessagePayload(message)) {
          get().addMessage(message.senderId._id, message);
        }
      }),
      // Server xác nhận tin mình gửi: hội thoại với người nhận.
      socketService.subscribe("messageSent", (message: unknown) => {
        if (isMessagePayload(message)) {
          get().addMessage(message.receiverId._id, message);
        }
      }),
      socketService.subscribe(
        "userTyping",
        (data: { userId: string; isTyping: boolean }) => {
          get().setUserTyping(data.userId, data.isTyping);
        },
      ),
      socketService.subscribe("userOnline", (data: { userId: string }) => {
        get().setUserOnline(data.userId, true);
      }),
      socketService.subscribe("userOffline", (data: { userId: string }) => {
        get().setUserOnline(data.userId, false);
      }),
      // Nối lại (vd. sau khi token hết hạn): server gửi lại danh sách online; vào lại
      // phòng hội thoại đang mở.
      socketService.subscribe("connect", () => {
        set({ onlineUsers: [], typingUsers: {} });
        const current = get().currentConversation;
        if (current) socketService.joinConversation(current);
      }),
    ];
    unsubscribeChatEvents = () => offs.forEach((off) => off());
  },

  disconnectSocket: () => {
    unsubscribeChatEvents?.();
    unsubscribeChatEvents = null;
    socketService.disconnect();
    set({ onlineUsers: [], typingUsers: {} });
  },
}));
