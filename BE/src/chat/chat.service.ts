import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Message, MessageDocument } from './schemas/message.schema';
import { SendMessageDto } from './dto/send-message.dto';
import { ListMessagesDto } from './dto/list-messages.dto';
import {
  NEWEST_FIRST,
  isPaged,
  olderThan,
  pageSizeOf,
  toPage,
} from '../common/pagination/cursor';
import { User, UserDocument } from '../users/schemas/user.schema';
import { ClassDocument, ClassEntity } from '../classes/schemas/class.schema';
import { NOT_ARCHIVED } from '../common/archive/archive';
import { UserRole } from '../common/enums/role.enum';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  idVariantsOf,
  isObjectIdString,
  toIdString,
} from '../common/authz';
import { emailMatcher } from '../common/email-match';

/** Chỉ 3 trường cho danh bạ chat (G5a-1): không email, không passwordHash. */
export type ChatUserSummary = {
  _id: Types.ObjectId;
  name: string;
  role: string;
};

/** Danh bạ được cache ngắn để sự kiện WS dày (typing) không truy vấn lại mỗi lần. */
const CONTACT_CACHE_MS = 30_000;

@Injectable()
export class ChatService {
  private readonly contactCache = new Map<
    string,
    { at: number; ids: Promise<Set<string>> }
  >();

  constructor(
    @InjectModel(Message.name) private readonly model: Model<MessageDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classModel: Model<ClassDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly authz: AccessPolicyService,
  ) {}

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  // ==================== DANH BẠ ====================

  /**
   * Danh bạ theo bảng phân quyền SEC-04 (chưa gồm admin):
   * - GV: HS các lớp mình dạy + PH của các em (childrenIds hoặc childEmail).
   * - HS: GV các lớp mình học.
   * - PH: GV các lớp của con.
   * - Admin: không giới hạn (xử lý ở canContact), danh sách này rỗng.
   */
  private async computeContactIds(actor: Actor): Promise<Set<string>> {
    const ids = new Set<string>();
    switch (actor.role) {
      case UserRole.Teacher: {
        const studentIds = [...(await this.authz.getTaughtStudentIds(actor))];
        studentIds.forEach((id) => ids.add(id));
        if (studentIds.length > 0) {
          const students = await this.userModel
            .find(
              { _id: { $in: studentIds.map((id) => new Types.ObjectId(id)) } },
              { email: 1 },
            )
            .lean()
            .exec();
          const emails = students
            .map((s) => s.email)
            .filter((e): e is string => !!e);
          // aggregate: không ép kiểu, khớp cả childrenIds lưu dạng chuỗi cũ.
          const parents = await this.userModel
            .aggregate<{ _id: Types.ObjectId }>([
              {
                $match: {
                  role: UserRole.Parent,
                  $or: [
                    { childrenIds: { $in: idVariantsOf(studentIds) } },
                    ...(emails.length > 0
                      ? [{ childEmail: { $in: emails.map(emailMatcher) } }]
                      : []),
                  ],
                },
              },
              { $project: { _id: 1 } },
            ])
            .exec();
          parents.forEach((p) => ids.add(p._id.toString()));
        }
        break;
      }
      case UserRole.Student:
      case UserRole.Parent: {
        const studentIds =
          actor.role === UserRole.Student
            ? [actor.id]
            : [...(await this.authz.getChildIds(actor))];
        if (studentIds.length === 0) break;
        const classes = await this.classModel
          .aggregate<{
            teacherId?: unknown;
          }>([
            { $match: { studentIds: { $in: idVariantsOf(studentIds) } } },
            { $project: { teacherId: 1 } },
          ])
          .exec();
        classes.forEach((c) => {
          const t = toIdString(c.teacherId);
          if (t) ids.add(t);
        });
        break;
      }
      default:
        break;
    }
    ids.delete(actor.id);
    if (ids.size > 0) {
      const archived = await this.userModel
        .find({ _id: { $in: [...ids] }, archivedAt: { $ne: null } }, { _id: 1 })
        .lean()
        .exec();
      archived.forEach((u) => ids.delete(u._id.toString()));
    }
    return ids;
  }

  /**
   * `cached`: dùng cache 30 giây, chỉ cho sự kiện WS dày (typing, online/offline).
   * Gửi tin và danh bạ REST luôn tính mới.
   */
  contactIds(actor: Actor, cached = false): Promise<Set<string>> {
    if (!cached) return this.computeContactIds(actor);
    const now = Date.now();
    const hit = this.contactCache.get(actor.id);
    if (hit && now - hit.at < CONTACT_CACHE_MS) return hit.ids;
    const ids = this.computeContactIds(actor);
    this.contactCache.set(actor.id, { at: now, ids });
    ids.catch(() => this.contactCache.delete(actor.id));
    if (this.contactCache.size > 5000) {
      for (const [k, v] of this.contactCache) {
        if (now - v.at >= CONTACT_CACHE_MS) this.contactCache.delete(k);
      }
    }
    return ids;
  }

  private async isAdminUser(userId: string): Promise<boolean> {
    return !!(await this.userModel.exists({
      _id: new Types.ObjectId(userId),
      role: UserRole.Admin,
      ...NOT_ARCHIVED,
    }));
  }

  /**
   * G5a-4, G5a-V1: được nhắn tin cho người này không.
   * Admin nhắn được mọi tài khoản; ai cũng nhắn (trả lời) được admin; còn lại theo danh bạ.
   */
  async canContact(
    actor: Actor,
    otherUserId: unknown,
    cached = false,
  ): Promise<boolean> {
    const other = toIdString(otherUserId);
    if (!other || !isObjectIdString(other) || other === actor.id) return false;
    if (this.authz.isAdmin(actor)) {
      return !!(await this.userModel.exists({
        _id: new Types.ObjectId(other),
        ...NOT_ARCHIVED,
      }));
    }
    if ((await this.contactIds(actor, cached)).has(other)) return true;
    return this.isAdminUser(other);
  }

  /**
   * Ai được nhận trạng thái online/offline của actor (quyết định d): danh bạ của họ.
   * Admin: chỉ các admin khác (không phát trạng thái của admin cho cả trung tâm).
   */
  async presenceAudience(actor: Actor): Promise<string[]> {
    if (this.authz.isAdmin(actor)) {
      const admins = await this.userModel
        .find(
          { role: UserRole.Admin, _id: { $ne: new Types.ObjectId(actor.id) } },
          { _id: 1 },
        )
        .lean()
        .exec();
      return admins.map((a) => a._id.toString());
    }
    return [...(await this.contactIds(actor, true))];
  }

  // ==================== TIN NHẮN ====================

  /** Người nhận không thuộc danh bạ => 404, không phân biệt với id không tồn tại (G5a-V1). */
  async send(actor: Actor, dto: SendMessageDto) {
    if (!(await this.canContact(actor, dto.receiverId))) this.notFound();
    return this.model.create({
      senderId: new Types.ObjectId(actor.id),
      receiverId: new Types.ObjectId(dto.receiverId),
      content: dto.content,
      isRead: false,
    });
  }

  /**
   * Tin nhắn giữa actor và `with`, trong mỗi trang xếp cũ trước. Trang đầu là các tin mới nhất.
   * Có `limit` hoặc `before` thì trả `{items, nextCursor}`, không thì trả mảng như cũ.
   * `with` sai định dạng => 404.
   */
  async list(actor: Actor, query: ListMessagesDto) {
    if (!query.with) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'CHAT_WITH_REQUIRED',
        message: 'Hãy chọn người trò chuyện',
      });
    }
    if (!isObjectIdString(query.with)) this.notFound();
    const me = new Types.ObjectId(actor.id);
    const other = new Types.ObjectId(query.with);
    const older = olderThan(query.before);
    const size = pageSizeOf(query);
    const rows = await this.model
      .find({
        $or: [
          { senderId: me, receiverId: other, ...older },
          { senderId: other, receiverId: me, ...older },
        ],
      })
      .populate('senderId', 'name role')
      .populate('receiverId', 'name role')
      .sort(NEWEST_FIRST)
      .limit(size + 1)
      .exec();
    const { items, nextCursor } = toPage(rows, size);
    items.reverse();
    return isPaged(query) ? { items, nextCursor } : items;
  }

  async getConversations(actor: Actor) {
    const userId = new Types.ObjectId(actor.id);
    return this.model.aggregate([
      { $match: { $or: [{ senderId: userId }, { receiverId: userId }] } },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: {
            $cond: [{ $eq: ['$senderId', userId] }, '$receiverId', '$senderId'],
          },
          lastMessage: { $first: '$$ROOT' },
          unreadCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$receiverId', userId] },
                    { $eq: ['$isRead', false] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'otherUser',
          pipeline: [{ $project: { _id: 1, name: 1, role: 1 } }],
        },
      },
      { $unwind: '$otherUser' },
      { $project: { otherUser: 1, lastMessage: 1, unreadCount: 1 } },
      { $sort: { 'lastMessage.createdAt': -1 } },
    ]);
  }

  /** Danh bạ để bắt đầu cuộc trò chuyện. Admin: [] như cũ. Chỉ _id, name, role (G5a-1). */
  async getAvailableUsers(actor: Actor): Promise<ChatUserSummary[]> {
    const ids = [...(await this.contactIds(actor))];
    if (ids.length === 0) return [];
    const users = await this.userModel
      .find(
        { _id: { $in: ids.map((id) => new Types.ObjectId(id)) } },
        { name: 1, role: 1 },
      )
      .sort({ role: 1, name: 1 })
      .lean()
      .exec();
    return users.map((u) => ({ _id: u._id, name: u.name, role: u.role }));
  }

  async markAsRead(actor: Actor, otherUserId: string) {
    return this.model.updateMany(
      {
        senderId: new Types.ObjectId(otherUserId),
        receiverId: new Types.ObjectId(actor.id),
        isRead: false,
      },
      { $set: { isRead: true } },
    );
  }
}
