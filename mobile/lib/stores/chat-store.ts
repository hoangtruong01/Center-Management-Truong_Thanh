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

const initialState = {
    conversations: [],
    messages: {},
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
            const response = await api.get(`/chat/messages?with=${otherUserId}`);
            const messages = response.data;

            set(state => ({
                messages: {
                    ...state.messages,
                    [otherUserId]: messages,
                },
                isLoading: false,
            }));
        } catch (error: any) {
            console.error('[Chat] Error fetching messages:', error);
            set({ error: error.message, isLoading: false });
        }
    },

    sendMessage: async (receiverId: string, content: string) => {
        // Messages fetched to check for a saved copy after a lost ack
        const checked: { list: Message[] | null } = { list: null };
        const result = await sendChatMessage(receiverId, content, {
            isConnected: () => socketService.isConnected(),
            emitWithAck: (payload, timeoutMs) => socketService.sendMessageWithAck(payload, timeoutMs),
            reconnect: () => socketService.reconnectWithFreshToken(),
            postHttp: (payload) => api.post('/chat/messages', payload),
            wasSaved: async (payload, sinceMs) => {
                const res = await api.get(`/chat/messages?with=${receiverId}`);
                checked.list = Array.isArray(res.data) ? res.data : null;
                return hasSavedCopy(res.data, payload.receiverId, payload.content, sinceMs);
            },
        });

        if (result.ok && result.via === 'http') {
            // Saved without the socket: show it from the server's copy, and
            // bring the socket back for live messages.
            get().fetchMessages(receiverId);
            get().fetchConversations();
            if (!socketService.isConnected()) socketService.reconnectWithFreshToken().catch(() => {});
        } else if (result.ok && checked.list) {
            // The ack was lost but the message is saved: show the server's list.
            const list = checked.list;
            set((state) => ({ messages: { ...state.messages, [receiverId]: list } }));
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
