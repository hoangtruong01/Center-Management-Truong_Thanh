import { io, Socket } from 'socket.io-client';
import { API_BASE_URL } from './config';
import { refreshAccessTokenForDownload } from './api';

type Listener = (...args: any[]) => void;

/** Server kicks in a row (e.g. blocked account) before giving up. */
const MAX_KICKS = 3;
const KICK_WINDOW_MS = 60000;
const CONNECT_WAIT_MS = 8000;

class SocketService {
    private socket: Socket | null = null;
    private token: string | null = null;
    /** Listeners that survive a new socket being created (see subscribe). */
    private persistent = new Map<string, Set<Listener>>();
    private recovering: Promise<boolean> | null = null;
    private kicks: number[] = [];

    /**
     * One shared connection for chat and live notifications. A socket that is
     * reconnecting is reused (it re-sends `auth`), never replaced: a second
     * socket would leak and lose its listeners.
     */
    connect(token: string): Socket | null {
        if (this.socket) {
            this.updateToken(token);
            if (!this.socket.active) {
                // Closed by the server (e.g. rejected token): try again.
                this.socket.connect();
            }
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

        this.socket.on('disconnect', (reason: string) => {
            // The server closed it (expired token, account locked): socket.io
            // does not retry by itself. Get a new token and connect again.
            if (reason === 'io server disconnect' && this.socket === socket) {
                this.reconnectWithFreshToken().catch(() => {});
            }
        });

        this.socket.on('connect_error', (error: any) => {
            console.error('[Socket] Connection error:', error);
        });

        const socket = this.socket;
        this.persistent.forEach((listeners, event) =>
            listeners.forEach((listener) => socket.on(event, listener)),
        );

        return this.socket;
    }

    /**
     * Listens to `event` on the current socket and on any socket created
     * later (after logout/login). Returns the function that stops listening.
     */
    subscribe(event: string, listener: Listener): () => void {
        let listeners = this.persistent.get(event);
        if (!listeners) {
            listeners = new Set();
            this.persistent.set(event, listeners);
        }
        listeners.add(listener);
        this.socket?.on(event, listener);

        return () => {
            this.persistent.get(event)?.delete(listener);
            this.socket?.off(event, listener);
        };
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
            // Closed by the server with the old token: reconnect with the new one.
            if (!this.socket.active && !this.recovering) this.socket.connect();
        }
    }

    /**
     * After the server dropped the socket: refresh the access token (the same
     * single-flight refresh as HTTP; a refused refresh logs out) and connect
     * again. Gives up after MAX_KICKS drops within a minute.
     */
    reconnectWithFreshToken(): Promise<boolean> {
        if (this.recovering) return this.recovering;
        const socket = this.socket;
        if (!socket) return Promise.resolve(false);
        const now = Date.now();
        this.kicks = this.kicks.filter((t) => now - t < KICK_WINDOW_MS);
        if (this.kicks.length >= MAX_KICKS) return Promise.resolve(false);
        this.kicks.push(now);

        this.recovering = (async () => {
            const token = await refreshAccessTokenForDownload();
            if (!token || this.socket !== socket) return false;
            this.token = token;
            socket.auth = { token };
            if (socket.connected) return true;
            return new Promise<boolean>((resolve) => {
                const done = (ok: boolean) => {
                    clearTimeout(timer);
                    socket.off('connect', onConnect);
                    resolve(ok);
                };
                const onConnect = () => done(true);
                const timer = setTimeout(() => done(socket.connected), CONNECT_WAIT_MS);
                socket.on('connect', onConnect);
                socket.connect();
            });
        })().finally(() => {
            this.recovering = null;
        });
        return this.recovering;
    }

    /** Maintenance is over: back after the server closed or refused the connection. */
    resume(): void {
        if (!this.socket || this.socket.connected) return;
        this.kicks = [];
        this.reconnectWithFreshToken().catch(() => {});
    }

    disconnect(): void {
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
        }
        this.kicks = [];
    }

    getSocket(): Socket | null {
        return this.socket;
    }

    isConnected(): boolean {
        return this.socket?.connected || false;
    }

    // Chat methods
    /** Resolves with the server's ack; rejects when it does not come in time. */
    sendMessageWithAck(
        payload: { receiverId: string; content: string },
        timeoutMs: number,
    ): Promise<any> {
        const socket = this.socket;
        if (!socket?.connected) return Promise.reject(new Error('SOCKET_OFFLINE'));
        return socket.timeout(timeoutMs).emitWithAck('sendMessage', payload);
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
