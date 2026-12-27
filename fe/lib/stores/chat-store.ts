import { create } from "zustand";
import { AxiosError } from "axios";
import { api } from "../api";
import { logError } from "@/lib/log";
import { addOlder, joinNewest, PAGE_SIZE, type CursorPage } from "@/lib/paging/cursor-page";
import { translateErrorMessage } from "./auth-store";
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

/** Các tin cũ hơn phần đã tải của một hội thoại. */
interface OlderMessages {
  /** Đã có trang mới nhất. */
  loaded: boolean;
  /** Con trỏ của trang kế tiếp, null = đã tới tin đầu tiên. Chỉ có nghĩa khi `loaded`. */
  cursor: string | null;
  loading: boolean;
  error: string | null;
  /** Vừa mất kết nối: sau tin này có thể thiếu tin, cho tới khi tải lại được trang mới nhất. */
  gapAfter?: string;
}

interface ChatState {
  conversations: Conversation[];
  /** Các trang đã tải, tin cũ trước. */
  messages: { [conversationId: string]: Message[] };
  /** Không có khoá = NOT_LOADED. */
  older: { [conversationId: string]: OlderMessages };
  /** `createdAt` của tin cuối người dùng đã xem. */
  seenUpTo: { [conversationId: string]: string };
  /** Như `seenUpTo`, phần server đã ghi nhận. */
  reportedUpTo: { [conversationId: string]: string };
  currentConversation: string | null;
  availableUsers: ChatUser[];
  onlineUsers: string[];
  typingUsers: { [userId: string]: boolean };
  isLoading: boolean;
  error: string | null;

  // Actions
  fetchConversations: () => Promise<void>;
  /** Các tin mới nhất. Đã có sẵn hội thoại thì ghép vào, không bỏ các trang cũ. */
  fetchMessages: (otherUserId: string) => Promise<void>;
  /** Trang tin cũ hơn (trang mới nhất, nếu chưa tải được). */
  loadOlderMessages: (otherUserId: string) => Promise<void>;
  sendMessage: (receiverId: string, content: string) => Promise<void>;
  setCurrentConversation: (conversationId: string | null) => void;
  /** Người dùng đang xem hội thoại này: các tin đang có tính là đã đọc. */
  markAsRead: (otherUserId: string) => void;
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

/** Báo đã đọc cho một hội thoại không dày hơn mức này, dù nhiều tin tới liền nhau. */
const READ_REPORT_GAP_MS = 2_000;
/** Hội thoại đang báo đã đọc; true = có tin được xem sau đó, cần báo thêm. */
const readReports = new Map<string, boolean>();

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

export const NOT_LOADED: OlderMessages = {
  loaded: false,
  cursor: null,
  loading: false,
  error: null,
};

const olderOf = (state: ChatState, otherUserId: string) =>
  state.older[otherUserId] ?? NOT_LOADED;

const loadError = (error: unknown) => translateErrorMessage(error, "Không thể tải tin nhắn");

/** BE xếp tin cũ trước trong mỗi trang; đổi sang mới nhất trước để ghép trang. */
async function getMessages(otherUserId: string, before?: string): Promise<CursorPage<Message>> {
  const { data } = await api.get<CursorPage<Message>>("/chat/messages", {
    params: { with: otherUserId, limit: PAGE_SIZE, before },
  });
  return { items: [...data.items].reverse(), nextCursor: data.nextCursor };
}

/** Hội thoại đã xem tới tin cuối thì không còn tin chưa đọc, kể cả khi server chưa kịp ghi nhận. */
const withSeen = (conversations: Conversation[], seenUpTo: ChatState["seenUpTo"]) =>
  conversations.map((c) =>
    c.unreadCount > 0 && c.lastMessage.createdAt <= (seenUpTo[c.otherUser._id] ?? "")
      ? { ...c, unreadCount: 0 }
      : c,
  );

/** Có kết nối lại: các hội thoại đã tải có thể thiếu tin sau tin cuối đang có. */
const withGaps = (state: ChatState) =>
  Object.fromEntries(
    Object.entries(state.older).map(([id, older]) => [
      id,
      older.loaded && older.gapAfter === undefined
        ? { ...older, gapAfter: state.messages[id]?.at(-1)?._id ?? "" }
        : older,
    ]),
  );

/** Phần state thay đổi khi có trang mới nhất của một hội thoại. */
function withNewest(state: ChatState, otherUserId: string, page: CursorPage<Message>) {
  const before = olderOf(state, otherUserId);
  const current = [...(state.messages[otherUserId] ?? [])].reverse();
  // Chỉ ghép với phần liền mạch: chưa có trang mới nhất, hoặc sau chỗ mất kết nối, thì
  // những gì đang có chỉ là tin vừa nhận qua socket.
  const from =
    before.gapAfter === undefined ? 0 : current.findIndex((m) => m._id === before.gapAfter);
  const { items, nextCursor } = joinNewest(
    before.loaded && from >= 0
      ? { items: current.slice(from), nextCursor: before.cursor }
      : { items: [], nextCursor: null },
    page,
  );
  // Tin tới qua socket trong lúc chờ trang này.
  const ids = new Set(items.map((m) => m._id));
  const newest = page.items[0]?.createdAt ?? "";
  const live = current.filter((m) => m.createdAt >= newest && !ids.has(m._id));
  return {
    messages: { ...state.messages, [otherUserId]: [...live, ...items].reverse() },
    older: {
      ...state.older,
      [otherUserId]: {
        loaded: true,
        cursor: nextCursor,
        // Trang cũ đang tải dở vẫn nối tiếp được thì chờ nó.
        loading: before.loaded && before.loading && before.cursor === nextCursor,
        error: null,
      },
    },
  };
}

/** Báo server các tin đã xem. Lỗi thì thôi, lần xem sau báo lại. */
async function reportRead(otherUserId: string) {
  if (readReports.has(otherUserId)) {
    readReports.set(otherUserId, true);
    return;
  }
  readReports.set(otherUserId, false);
  const upTo = useChatStore.getState().seenUpTo[otherUserId];
  try {
    await api.post("/chat/mark-as-read", { otherUserId });
    useChatStore.setState((state) =>
      // Đã đăng xuất trong lúc chờ thì bỏ qua.
      otherUserId in state.seenUpTo
        ? { reportedUpTo: { ...state.reportedUpTo, [otherUserId]: upTo } }
        : {},
    );
  } catch (error: unknown) {
    logError("Không báo được tin đã đọc:", error);
  }
  await new Promise((resolve) => setTimeout(resolve, READ_REPORT_GAP_MS));
  const hasMore = readReports.get(otherUserId);
  readReports.delete(otherUserId);
  // Server ghi nhận cả hội thoại, nên có tin chưa xem thì để lần xem sau mới báo.
  const { messages, seenUpTo } = useChatStore.getState();
  const last = messages[otherUserId]?.at(-1);
  if (hasMore && last && last.createdAt === seenUpTo[otherUserId]) void reportRead(otherUserId);
}

export const useChatStore = create<ChatState>((set, get) => ({
  conversations: [],
  messages: {},
  older: {},
  seenUpTo: {},
  reportedUpTo: {},
  currentConversation: null,
  availableUsers: [],
  onlineUsers: [],
  typingUsers: {},
  isLoading: false,
  error: null,

  fetchConversations: async () => {
    try {
      set({ isLoading: true, error: null });
      const response = await api.get<Conversation[]>("/chat/conversations");
      set((state) => ({
        conversations: withSeen(response.data, state.seenUpTo),
        isLoading: false,
      }));
    } catch (error: unknown) {
      set({
        error: translateErrorMessage(error, "Không thể tải cuộc trò chuyện"),
        isLoading: false,
      });
    }
  },

  fetchMessages: async (otherUserId: string) => {
    const isFirst = !olderOf(get(), otherUserId).loaded;
    set((state) => ({
      error: null,
      ...(isFirst
        ? { older: { ...state.older, [otherUserId]: { ...NOT_LOADED, loading: true } } }
        : {}),
    }));
    try {
      const page = await getMessages(otherUserId);
      set((state) => withNewest(state, otherUserId, page));
    } catch (error: unknown) {
      logError("Không tải được tin nhắn:", error);
      const message = loadError(error);
      set((state) =>
        olderOf(state, otherUserId).loaded
          ? { error: message }
          : { older: { ...state.older, [otherUserId]: { ...NOT_LOADED, error: message } } },
      );
    }
  },

  loadOlderMessages: async (otherUserId: string) => {
    const before = olderOf(get(), otherUserId);
    if (before.loading) return;
    if (!before.loaded) return get().fetchMessages(otherUserId);
    if (!before.cursor) return;

    const patch = (state: ChatState, older: Partial<OlderMessages>) => ({
      older: { ...state.older, [otherUserId]: { ...olderOf(state, otherUserId), ...older } },
    });
    set((state) => patch(state, { loading: true, error: null }));
    // Hội thoại vừa được thay bằng trang mới hơn: trang này không còn nối tiếp nữa.
    const follows = () => olderOf(get(), otherUserId).cursor === before.cursor;
    try {
      const page = await getMessages(otherUserId, before.cursor);
      if (!follows()) return;
      const newestFirst = [...(get().messages[otherUserId] ?? [])].reverse();
      const { items, nextCursor } = addOlder(newestFirst, page);
      set((state) => ({
        messages: { ...state.messages, [otherUserId]: items.reverse() },
        ...patch(state, { cursor: nextCursor, loading: false }),
      }));
    } catch (error: unknown) {
      logError("Không tải được tin nhắn cũ hơn:", error);
      if (follows()) {
        set((state) => patch(state, { loading: false, error: loadError(error) }));
      }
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

  markAsRead: (otherUserId: string) => {
    const { messages, seenUpTo, reportedUpTo } = get();
    const list = messages[otherUserId] ?? [];
    const last = list.at(-1);
    if (!last) return;
    if (seenUpTo[otherUserId] !== last.createdAt) {
      set((state) => {
        const seen = { ...state.seenUpTo, [otherUserId]: last.createdAt };
        return { seenUpTo: seen, conversations: withSeen(state.conversations, seen) };
      });
    }
    const reported = reportedUpTo[otherUserId] ?? "";
    const isUnread = (m: Message) =>
      m.senderId?._id === otherUserId && !m.isRead && m.createdAt > reported;
    if (list.some(isUnread)) void reportRead(otherUserId);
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
      // Vừa vào trang thì lấy số chưa đọc cho nút chat. Nối lại (vd. sau khi token hết hạn):
      // server gửi lại danh sách online; vào lại phòng hội thoại đang mở và lấy các tin đã
      // tới trong lúc mất kết nối.
      socketService.subscribe("connect", () => {
        set((state) => ({ onlineUsers: [], typingUsers: {}, older: withGaps(state) }));
        void get().fetchConversations();
        const current = get().currentConversation;
        if (!current) return;
        socketService.joinConversation(current);
        void get().fetchMessages(current);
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
