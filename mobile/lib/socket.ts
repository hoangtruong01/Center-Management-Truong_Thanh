import { io, Socket } from 'socket.io-client';
import { API_BASE_URL } from './config';

class SocketService {
    private socket: Socket | null = null;
    private token: string | null = null;

    connect(token: string): Socket | null {
        if (this.socket?.connected) {
            return this.socket;
        }

        this.token = token;
        this.socket = io(API_BASE_URL, {
            auth: {
                token: token,
            },
            extraHeaders: {
                Authorization: `Bearer ${token}`,
            },
            transports: ['websocket', 'polling'],
            forceNew: true,
        });

        this.socket.on('connect', () => {
            console.log('[Socket] Connected to server');
        });

        this.socket.on('disconnect', () => {
            console.log('[Socket] Disconnected from server');
        });

        this.socket.on('connect_error', (error: any) => {
            console.error('[Socket] Connection error:', error);
        });

        return this.socket;
    }

    /**
     * Called after the access token is refreshed. The live connection was
     * authenticated at handshake, but automatic reconnects (after a network
     * drop) re-send `auth`, so it must carry the new token, not the expired one.
     */
    updateToken(token: string): void {
        this.token = token;
        if (this.socket) {
            this.socket.auth = { token };
        }
    }

    disconnect(): void {
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
        }
    }

    getSocket(): Socket | null {
        return this.socket;
    }

    isConnected(): boolean {
        return this.socket?.connected || false;
    }

    // Chat methods
    sendMessage(receiverId: string, content: string): void {
        if (!this.socket) return;

        this.socket.emit('sendMessage', {
            receiverId,
            content,
        });
    }

    joinConversation(otherUserId: string): void {
        if (!this.socket) return;

        this.socket.emit('joinConversation', { otherUserId });
    }

    leaveConversation(otherUserId: string): void {
        if (!this.socket) return;

        this.socket.emit('leaveConversation', { otherUserId });
    }

    setTyping(receiverId: string, isTyping: boolean): void {
        if (!this.socket) return;

        this.socket.emit('typing', { receiverId, isTyping });
    }

    // Event listeners
    onNewMessage(callback: (message: any) => void): void {
        if (!this.socket) return;
        this.socket.on('newMessage', callback);
    }

    onMessageSent(callback: (message: any) => void): void {
        if (!this.socket) return;
        this.socket.on('messageSent', callback);
    }

    onUserTyping(callback: (data: { userId: string; userName: string; isTyping: boolean }) => void): void {
        if (!this.socket) return;
        this.socket.on('userTyping', callback);
    }

    onUserOnline(callback: (data: { userId: string; name: string }) => void): void {
        if (!this.socket) return;
        this.socket.on('userOnline', callback);
    }

    onUserOffline(callback: (data: { userId: string }) => void): void {
        if (!this.socket) return;
        this.socket.on('userOffline', callback);
    }

    // Remove listeners
    off(event: string, callback?: any): void {
        if (!this.socket) return;
        this.socket.off(event, callback);
    }
}

export const socketService = new SocketService();
export default socketService;
