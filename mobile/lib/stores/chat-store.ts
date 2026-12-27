import { create } from 'zustand';
import api from '../api';
import socketService from '../socket';
import {
    appendUnique,
    conversationOf,
    hasSavedCopy,
    idOf,
    sendChatMessage,
    type SendResult,
} from '../chat/send';
import { withNewestPage } from '../chat/pages';
import { addOlder, PAGE_SIZE, readPage } from '../paging/cursor-page';

export interface ChatUserRef {
    _id: string;
    name: string;
    role: string;
}

export interface Message {
    _id: string;
    /** Populated in message lists; a raw id in conversations' lastMessage; null if the sender was deleted. */
    senderId: ChatUserRef | string | null;
    receiverId: {
        _id: string;
        name: string;
        role: string;
    };
    content: string;
    createdAt: string;
    isRead?: boolean;
}

export interface Conversation {
    _id: string;
    otherUser: {
        _id: string;
        name: string;
        role: string;
    };
    lastMessage: Message;
    unreadCount: number;
}

export interface ChatUser {
    _id: string;
    name: string;
    role: string;
    isOnline?: boolean;
}

/** Messages before the ones loaded. cursor null: the conversation starts there. */
export interface OlderMessages {
    cursor: string | null;
    loading: boolean;
    /** Asked again only when the user taps "Thử lại". */
    failed: boolean;
}

interface ChatState {
    conversations: Conversation[];
    /** Pages loaded so far, oldest message first. */
    messages: { [conversationId: string]: Message[] };
    older: { [conversationId: string]: OlderMessages };
    currentConversation: string | null;
    availableUsers: ChatUser[];
    onlineUsers: string[];
    typingUsers: { [userId: string]: boolean };
    isLoading: boolean;
    error: string | null;

    // Actions
    fetchConversations: () => Promise<void>;
    fetchMessages: (otherUserId: string) => Promise<void>;
    loadOlderMessages: (otherUserId: string) => Promise<void>;
    /** Sends once; ok=false carries a Vietnamese message and nothing is shown as sent. */
    sendMessage: (receiverId: string, content: string) => Promise<SendResult>;
    setCurrentConversation: (conversationId: string | null) => void;
    fetchAvailableUsers: () => Promise<void>;
    /** `mine`: from "messageSent" (I sent it) rather than "newMessage". */
    addMessage: (message: Message, mine?: boolean) => void;
    setUserTyping: (userId: string, isTyping: boolean) => void;
    setUserOnline: (userId: string, isOnline: boolean) => void;
    initializeSocket: (token: string) => void;
    disconnectSocket: () => void;
    markAsRead: (otherUserId: string) => Promise<void>;
    reset: () => void;
}

const newestPage = (otherUserId: string) =>
    api.get('/chat/messages', { params: { with: otherUserId, limit: PAGE_SIZE } });

/** State with the newest page of a conversation put in. */
const showNewest = (state: ChatState, otherUserId: string, data: unknown) => {
    const page = readPage<Message>(data);
    const { list, joined } = withNewestPage(state.messages[otherUserId], page.items);
    const older = state.older[otherUserId];
    return {
        messages: { ...state.messages, [otherUserId]: list },
        older: joined && older
            ? state.older
            : { ...state.older, [otherUserId]: { cursor: page.nextCursor, loading: false, failed: false } },
    };
};

const initialState = {
    conversations: [],
    messages: {},
    older: {},
    currentConversation: null,
    availableUsers: [],
    onlineUsers: [],
    typingUsers: {},
    isLoading: false,
    error: null,
};

export const useChatStore = create<ChatState>((set, get) => ({
    ...initialState,

    fetchConversations: async () => {
        try {
            set({ isLoading: true, error: null });
            const response = await api.get('/chat/conversations');
            set({ conversations: response.data, isLoading: false });
        } catch (error: any) {
            console.error('[Chat] Error fetching conversations:', error);
            set({ error: error.message, isLoading: false });
        }
    },

    fetchMessages: async (otherUserId: string) => {
        try {
            set({ isLoading: true, error: null });
            const response = await newestPage(otherUserId);
            set(state => ({ ...showNewest(state, otherUserId, response.data), isLoading: false }));
        } catch (error: any) {
            console.error('[Chat] Error fetching messages:', error);
            set({ error: error.message, isLoading: false });
        }
    },

    loadOlderMessages: async (otherUserId: string) => {
        const older = get().older[otherUserId];
        if (!older?.cursor || older.loading) return;
        const put = (value: OlderMessages, messages?: Message[]) =>
            set(state => ({
                older: { ...state.older, [otherUserId]: value },
                ...(messages ? { messages: { ...state.messages, [otherUserId]: messages } } : {}),
            }));
        put({ ...older, loading: true, failed: false });
        // The conversation was loaded again from its newest page meanwhile
        const isSame = () => get().older[otherUserId]?.cursor === older.cursor;
        try {
            const response = await api.get('/chat/messages', {
                params: { with: otherUserId, limit: PAGE_SIZE, before: older.cursor },
            });
            if (!isSame()) return;
            const page = readPage<Message>(response.data);
            const newestFirst = [...(get().messages[otherUserId] || [])].reverse();
            put(
                { cursor: page.nextCursor, loading: false, failed: false },
                addOlder(newestFirst, [...page.items].reverse()).reverse(),
            );
        } catch (error: any) {
            console.error('[Chat] Error fetching older messages:', error);
            if (isSame()) put({ ...older, loading: false, failed: true });
        }
    },

    sendMessage: async (receiverId: string, content: string) => {
        // Messages fetched to check for a saved copy after a lost ack
        const checked: { data: unknown } = { data: null };
        const result = await sendChatMessage(receiverId, content, {
            isConnected: () => socketService.isConnected(),
            emitWithAck: (payload, timeoutMs) => socketService.sendMessageWithAck(payload, timeoutMs),
            reconnect: () => socketService.reconnectWithFreshToken(),
            postHttp: (payload) => api.post('/chat/messages', payload),
            wasSaved: async (payload, sinceMs) => {
                const res = await newestPage(receiverId);
                checked.data = res.data;
                return hasSavedCopy(readPage(res.data).items, payload.receiverId, payload.content, sinceMs);
            },
        });

        if (result.ok && result.via === 'http') {
            // Saved without the socket: show it from the server's copy, and
            // bring the socket back for live messages.
            get().fetchMessages(receiverId);
            get().fetchConversations();
            if (!socketService.isConnected()) socketService.reconnectWithFreshToken().catch(() => {});
        } else if (result.ok && checked.data) {
            // The ack was lost but the message is saved: show the server's list.
            set((state) => showNewest(state, receiverId, checked.data));
        }
        return result;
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
            const response = await api.get('/chat/available-users');
            const users = response.data.map((user: any) => ({
                ...user,
                isOnline: get().onlineUsers.includes(user._id),
            }));
            set({ availableUsers: users, isLoading: false });
        } catch (error: any) {
            console.error('[Chat] Error fetching available users:', error);
            set({ error: error.message, isLoading: false });
        }
    },

    addMessage: (message: Message, mine = false) => {
        // Filed under the other person, not the open conversation: a message
        // from someone else must not appear in the chat that is on screen.
        const otherUserId = conversationOf(message, mine);
        if (!otherUserId) return;

        set(state => ({
            messages: {
                ...state.messages,
                [otherUserId]: appendUnique(state.messages[otherUserId], message),
            },
        }));

        // Update conversation list
        get().fetchConversations();
    },

    setUserTyping: (userId: string, isTyping: boolean) => {
        set(state => ({
            typingUsers: {
                ...state.typingUsers,
                [userId]: isTyping,
            },
        }));
    },

    setUserOnline: (userId: string, isOnline: boolean) => {
        set(state => {
            const onlineUsers = isOnline
                ? [...state.onlineUsers.filter(id => id !== userId), userId]
                : state.onlineUsers.filter(id => id !== userId);

            const availableUsers = state.availableUsers.map(user =>
                user._id === userId ? { ...user, isOnline } : user
            );

            return { onlineUsers, availableUsers };
        });
    },

    initializeSocket: (token: string) => {
        const socket = socketService.connect(token);

        if (socket) {
            // Screens call this again whenever accessToken changes (e.g. after a
            // token refresh). connect() then returns the same socket, so drop the
            // previous handlers first or every message would be added twice.
            ['newMessage', 'messageSent', 'userTyping', 'userOnline', 'userOffline']
                .forEach((event) => socketService.off(event));

            // Listen for new messages
            socketService.onNewMessage((message: Message) => {
                get().addMessage(message);
            });

            // Listen for sent message confirmation
            socketService.onMessageSent((message: Message) => {
                get().addMessage(message, true);
            });

            // Listen for typing events
            socketService.onUserTyping((data) => {
                get().setUserTyping(data.userId, data.isTyping);
            });

            // Listen for online/offline events
            socketService.onUserOnline((data) => {
                get().setUserOnline(data.userId, true);
            });

            socketService.onUserOffline((data) => {
                get().setUserOnline(data.userId, false);
            });
        }
    },

    markAsRead: async (otherUserId: string) => {
        try {
            await api.post('/chat/mark-as-read', { otherUserId });
            // Update local state to reflect that messages are read
            set(state => {
                const updatedConversations = state.conversations.map(conv =>
                    conv.otherUser._id === otherUserId ? { ...conv, unreadCount: 0 } : conv
                );

                const updatedMessages = { ...state.messages };
                if (updatedMessages[otherUserId]) {
                    updatedMessages[otherUserId] = updatedMessages[otherUserId].map(msg =>
                        idOf(msg.senderId) === otherUserId ? { ...msg, isRead: true } : msg
                    );
                }

                return {
                    conversations: updatedConversations,
                    messages: updatedMessages,
                };
            });
        } catch (error: any) {
            console.error('[Chat] Error marking as read:', error);
        }
    },

    disconnectSocket: () => {
        socketService.disconnect();
        set({ onlineUsers: [], typingUsers: {} });
    },

    reset: () => {
        socketService.disconnect();
        set(initialState);
    },
}));

export default useChatStore;
