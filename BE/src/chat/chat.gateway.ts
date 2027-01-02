import {
  WebSocketGateway,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ChatService } from './chat.service';
import {
  ConversationDto,
  SendMessageDto,
  TypingDto,
} from './dto/send-message.dto';
import { MessageDocument } from './schemas/message.schema';
import { UsersService } from '../users/users.service';
import { User } from '../users/schemas/user.schema';
import { isBlockedStatus, isTokenRevoked } from '../auth/jwt.strategy';
import { Actor, toActor } from '../common/authz';
import { UserRole } from '../common/enums/role.enum';
import {
  MaintenanceService,
  type MaintenanceStatus,
} from '../maintenance/maintenance.service';
import {
  AUTHENTICATED_ROOM,
  userRoom,
} from '../notifications/notification-events';

interface JwtPayload {
  sub: string;
  exp?: number;
  tv?: number;
}

interface SocketSession {
  userId: string;
  name: string;
  user: User;
  /** Hết hạn token (ms). Socket sống lâu hơn token thì bị ngắt (G5a-7). */
  expiresAt: number;
  hits: Map<string, number[]>;
}

type AuthedSocket = Socket & { data: { session?: SocketSession } };

type Ack =
  | { success: true; [k: string]: unknown }
  | { error: string; code: string };

/** PLT-20: bật, tắt hoặc đổi nội dung bảo trì. Người không phải admin nhận xong thì bị ngắt. */
export const MAINTENANCE_EVENT = 'maintenance';

/** Giới hạn mỗi socket trong 10 giây (G5a-7: WS không đi qua ThrottlerGuard). */
const RATE_WINDOW_MS = 10_000;
const RATE_LIMITS: Record<string, number> = {
  sendMessage: 20,
  typing: 40,
  conversation: 40,
};

export const CHAT_WS_ERROR = {
  UNAUTHORIZED: 'CHAT_UNAUTHORIZED',
  INVALID: 'CHAT_INVALID_PAYLOAD',
  NOT_FOUND: 'CHAT_RECEIVER_NOT_FOUND',
  RATE_LIMITED: 'CHAT_RATE_LIMITED',
  FAILED: 'CHAT_FAILED',
} as const;

@WebSocketGateway({
  cors: {
    origin: process.env.FRONTEND_URL || 'http://localhost:3001',
    credentials: true,
  },
})
@Injectable()
export class ChatGateway
  implements OnModuleInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(ChatGateway.name);

  /** userId -> tên và các socket đang mở (1 người có thể mở nhiều tab/thiết bị). */
  private readonly connectedUsers = new Map<
    string,
    { name: string; sockets: Set<string> }
  >();

  constructor(
    private readonly jwtService: JwtService,
    private readonly chatService: ChatService,
    private readonly usersService: UsersService,
    private readonly maintenance: MaintenanceService,
  ) {}

  onModuleInit(): void {
    this.maintenance.onChange((status) => this.maintenanceChanged(status));
  }

  private maintenanceChanged(status: MaintenanceStatus): void {
    const sockets = this.server?.sockets?.sockets;
    if (!sockets) return;
    for (const socket of sockets.values() as Iterable<AuthedSocket>) {
      const session = socket.data.session;
      // Chưa xác thực xong: handleConnection tự kiểm trước khi cho vào.
      if (!session) continue;
      socket.emit(MAINTENANCE_EVENT, status);
      if (status.enabled && (session.user.role as UserRole) !== UserRole.Admin) {
        socket.disconnect();
      }
    }
  }

  async handleConnection(client: AuthedSocket) {
    try {
      const auth = client.handshake.auth as { token?: unknown } | undefined;
      const header = client.handshake.headers.authorization;
      const token =
        (typeof auth?.token === 'string' && auth.token) ||
        (typeof header === 'string' ? header.replace(/^Bearer\s+/i, '') : '');
      if (!token) {
        client.disconnect();
        return;
      }

      const payload = this.jwtService.verify<JwtPayload>(token);
      const user = await this.usersService
        .findById(payload.sub)
        .catch(() => null);
      // SEC-03 (3.2): token của phiên đã thu hồi không được kết nối.
      if (
        !user ||
        isBlockedStatus(user.status) ||
        isTokenRevoked(payload, user)
      ) {
        client.disconnect();
        return;
      }

      const maintenance = await this.maintenance.current();
      if (maintenance.enabled && (user.role as UserRole) !== UserRole.Admin) {
        client.emit(MAINTENANCE_EVENT, maintenance);
        client.disconnect();
        return;
      }

      const userId = payload.sub;
      client.data.session = {
        userId,
        name: user.name,
        user,
        expiresAt: payload.exp ? payload.exp * 1000 : Number.POSITIVE_INFINITY,
        hits: new Map(),
      };

      // Chỉ server cho socket vào phòng của chính người dùng.
      await client.join(userRoom(userId));
      // Room chung cho thông báo gửi tất cả (chỉ socket đã xác thực).
      await client.join(AUTHENTICATED_ROOM);

      const entry = this.connectedUsers.get(userId) ?? {
        name: user.name,
        sockets: new Set<string>(),
      };
      const firstSocket = entry.sockets.size === 0;
      entry.sockets.add(client.id);
      this.connectedUsers.set(userId, entry);

      // Quyết định (d): chỉ báo cho danh bạ, không phát cho cả trung tâm (G5a-5).
      const audience = await this.chatService.presenceAudience(toActor(user));
      if (firstSocket && audience.length > 0) {
        this.server
          .to(audience.map((id) => userRoom(id)))
          .emit('userOnline', { userId, name: user.name });
      }
      // Socket mới nhận ngay danh bạ đang online (cùng sự kiện userOnline, app không phải sửa).
      // Quan hệ danh bạ là 2 chiều nên đây đúng là những người được thấy mình online.
      for (const id of audience) {
        const online = this.connectedUsers.get(id);
        if (online && online.sockets.size > 0) {
          client.emit('userOnline', { userId: id, name: online.name });
        }
      }
    } catch {
      client.disconnect();
    }
  }

  async handleDisconnect(client: AuthedSocket) {
    const session = client.data.session;
    if (!session) return;
    const entry = this.connectedUsers.get(session.userId);
    entry?.sockets.delete(client.id);
    if (entry && entry.sockets.size > 0) return;
    this.connectedUsers.delete(session.userId);
    try {
      await this.emitPresence(toActor(session.user), 'userOffline', {
        userId: session.userId,
      });
    } catch (err) {
      this.logger.warn(
        `Không gửi được userOffline: ${(err as Error)?.message ?? err}`,
      );
    }
  }

  private async emitPresence(
    actor: Actor,
    event: string,
    payload: Record<string, unknown>,
  ) {
    const audience = await this.chatService.presenceAudience(actor);
    if (audience.length === 0) return;
    this.server.to(audience.map((id) => userRoom(id))).emit(event, payload);
  }

  // ==================== Kiểm tra cho từng sự kiện ====================

  /** Token hết hạn => ngắt. `freshUser`: đọc lại tài khoản để chặn tài khoản vừa bị khoá. */
  private async session(
    client: AuthedSocket,
    freshUser = false,
  ): Promise<{ s: SocketSession; actor: Actor } | null> {
    const s = client.data.session;
    if (!s) return null;
    if (Date.now() >= s.expiresAt) {
      client.disconnect();
      return null;
    }
    if (freshUser) {
      const user = await this.usersService.findById(s.userId).catch(() => null);
      if (!user || isBlockedStatus(user.status)) {
        client.disconnect();
        return null;
      }
      s.user = user;
    }
    // Actor mới cho mỗi sự kiện để cache phân quyền không bị cũ.
    return { s, actor: toActor(s.user) };
  }

  private limited(s: SocketSession, bucket: string): boolean {
    const now = Date.now();
    const recent = (s.hits.get(bucket) ?? []).filter(
      (t) => now - t < RATE_WINDOW_MS,
    );
    const over = recent.length >= (RATE_LIMITS[bucket] ?? 20);
    if (!over) recent.push(now);
    s.hits.set(bucket, recent);
    return over;
  }

  private async parse<T extends object>(
    cls: new () => T,
    data: unknown,
  ): Promise<T | null> {
    if (!data || typeof data !== 'object') return null;
    const dto = plainToInstance(cls, data);
    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    return errors.length === 0 ? dto : null;
  }

  private fail(code: string, error: string): Ack {
    return { error, code };
  }

  // ==================== Sự kiện ====================

  /** G5a-4, G5a-V1: chỉ gửi được cho người trong danh bạ; nội dung qua validate (G5a-7). */
  @SubscribeMessage('sendMessage')
  async handleMessage(
    @MessageBody() data: unknown,
    @ConnectedSocket() client: AuthedSocket,
  ): Promise<Ack> {
    const ctx = await this.session(client, true);
    if (!ctx) return this.fail(CHAT_WS_ERROR.UNAUTHORIZED, 'Unauthorized');
    if (this.limited(ctx.s, 'sendMessage')) {
      return this.fail(
        CHAT_WS_ERROR.RATE_LIMITED,
        'Bạn gửi quá nhanh, vui lòng thử lại sau',
      );
    }
    const dto = await this.parse(SendMessageDto, data);
    if (!dto) return this.fail(CHAT_WS_ERROR.INVALID, 'Tin nhắn không hợp lệ');

    try {
      const message = await this.chatService.send(ctx.actor, dto);
      const body = await this.messagePayload(message);
      this.server.to(userRoom(dto.receiverId)).emit('newMessage', body);
      client.emit('messageSent', body);
      return { success: true };
    } catch (err) {
      if (err instanceof NotFoundException) {
        return this.fail(CHAT_WS_ERROR.NOT_FOUND, 'Không tìm thấy người nhận');
      }
      this.logger.error(`Lỗi gửi tin nhắn: ${(err as Error)?.message ?? err}`);
      return this.fail(CHAT_WS_ERROR.FAILED, 'Failed to send message');
    }
  }

  /**
   * Payload chung của newMessage / messageSent (nhánh socket và HTTP giống hệt nhau).
   * Populate trên bản sao để không đổi tài liệu gốc (HTTP vẫn trả senderId dạng id).
   */
  private async messagePayload(message: MessageDocument) {
    const populated = await message.$clone().populate([
      { path: 'senderId', select: 'name role' },
      { path: 'receiverId', select: 'name role' },
    ]);
    return {
      _id: populated._id,
      senderId: populated.senderId,
      receiverId: populated.receiverId,
      content: populated.content,
      createdAt:
        (populated as unknown as { createdAt?: Date }).createdAt ?? new Date(),
    };
  }

  /**
   * Nhánh HTTP (POST /chat/messages, app dùng khi socket rớt): phát newMessage tới
   * người nhận và messageSent tới mọi socket của người gửi. Lỗi phát chỉ ghi log,
   * không làm hỏng request vì tin đã lưu.
   */
  async emitSentViaHttp(message: MessageDocument): Promise<void> {
    if (!this.server) return;
    try {
      const body = await this.messagePayload(message);
      this.server
        .to(userRoom(message.receiverId.toString()))
        .emit('newMessage', body);
      this.server
        .to(userRoom(message.senderId.toString()))
        .emit('messageSent', body);
    } catch (err) {
      this.logger.warn(
        `Không phát được tin nhắn gửi qua HTTP: ${(err as Error)?.message ?? err}`,
      );
    }
  }

  /** Chỉ báo "đang nhập" cho người trong danh bạ. */
  @SubscribeMessage('typing')
  async handleTyping(
    @MessageBody() data: unknown,
    @ConnectedSocket() client: AuthedSocket,
  ): Promise<Ack> {
    const ctx = await this.session(client);
    if (!ctx) return this.fail(CHAT_WS_ERROR.UNAUTHORIZED, 'Unauthorized');
    if (this.limited(ctx.s, 'typing')) {
      return this.fail(CHAT_WS_ERROR.RATE_LIMITED, 'Bạn thao tác quá nhanh');
    }
    const dto = await this.parse(TypingDto, data);
    if (!dto) return this.fail(CHAT_WS_ERROR.INVALID, 'Dữ liệu không hợp lệ');
    if (!(await this.chatService.canContact(ctx.actor, dto.receiverId, true))) {
      return this.fail(CHAT_WS_ERROR.NOT_FOUND, 'Không tìm thấy người nhận');
    }
    this.server.to(userRoom(dto.receiverId)).emit('userTyping', {
      userId: ctx.s.userId,
      userName: ctx.s.name,
      isTyping: dto.isTyping,
    });
    return { success: true };
  }

  @SubscribeMessage('joinConversation')
  async handleJoinConversation(
    @MessageBody() data: unknown,
    @ConnectedSocket() client: AuthedSocket,
  ): Promise<Ack> {
    const ctx = await this.session(client);
    if (!ctx) return this.fail(CHAT_WS_ERROR.UNAUTHORIZED, 'Unauthorized');
    if (this.limited(ctx.s, 'conversation')) {
      return this.fail(CHAT_WS_ERROR.RATE_LIMITED, 'Bạn thao tác quá nhanh');
    }
    const dto = await this.parse(ConversationDto, data);
    if (!dto) return this.fail(CHAT_WS_ERROR.INVALID, 'Dữ liệu không hợp lệ');
    // Phòng luôn chứa id của chính người dùng, nên không vào được hội thoại của người khác.
    const room = this.getConversationRoom(ctx.s.userId, dto.otherUserId);
    await client.join(room);
    return { success: true, room };
  }

  @SubscribeMessage('leaveConversation')
  async handleLeaveConversation(
    @MessageBody() data: unknown,
    @ConnectedSocket() client: AuthedSocket,
  ): Promise<Ack> {
    const ctx = await this.session(client);
    if (!ctx) return this.fail(CHAT_WS_ERROR.UNAUTHORIZED, 'Unauthorized');
    if (this.limited(ctx.s, 'conversation')) {
      return this.fail(CHAT_WS_ERROR.RATE_LIMITED, 'Bạn thao tác quá nhanh');
    }
    const dto = await this.parse(ConversationDto, data);
    if (!dto) return this.fail(CHAT_WS_ERROR.INVALID, 'Dữ liệu không hợp lệ');
    await client.leave(this.getConversationRoom(ctx.s.userId, dto.otherUserId));
    return { success: true };
  }

  private getConversationRoom(userId1: string, userId2: string): string {
    const sortedIds = [userId1, userId2].sort();
    return `conversation_${sortedIds[0]}_${sortedIds[1]}`;
  }

  isUserOnline(userId: string): boolean {
    return (this.connectedUsers.get(userId)?.sockets.size ?? 0) > 0;
  }

  getOnlineUsers(): string[] {
    return Array.from(this.connectedUsers.keys());
  }
}
