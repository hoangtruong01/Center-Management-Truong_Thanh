import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Notification,
  NotificationDocument,
  NotificationSchema,
} from './schemas/notification.schema';
import { CreateNotificationDto } from './dto/create-notification.dto';
import { ListNotificationsDto } from './dto/list-notifications.dto';
import {
  NEWEST_FIRST,
  isPaged,
  olderThan,
  pageSizeOf,
  toPage,
} from '../common/pagination/cursor';
import {
  Announcement,
  AnnouncementDocument,
} from '../announcements/schemas/announcement.schema';
import { User, UserDocument, UserSchema } from '../users/schemas/user.schema';
import { NOT_ARCHIVED } from '../common/archive/archive';
import { UserRole } from '../common/enums/role.enum';
import {
  ClassEntity,
  ClassDocument,
  ClassSchema,
} from '../classes/schemas/class.schema';

import { isDuplicateKeyError } from '../utils/mongo-errors';
import {
  AccessPolicyService,
  NOT_FOUND_MESSAGE,
} from '../common/authz/access-policy.service';
import { toActor } from '../common/authz/actor';
import { sameId, toIdString } from '../common/authz/id.util';
import { ChatGateway } from '../chat/chat.gateway';
import { subjectName } from '../common/subject-codes';
import { ADMIN_REPORT_KEY_PREFIX, PushService } from '../push/push.service';
import {
  AUTHENTICATED_ROOM,
  NOTIFICATION_NEW_EVENT,
  NotificationRealtimePayload,
  userRoom,
} from './notification-events';

/**
 * POST /notifications/notify-admin (giữ cho app cũ): mỗi người tối đa 5 lần/phút,
 * nội dung cắt ngắn, push chỉ hiện câu chung (xem pushTextFor).
 */
export const NOTIFY_ADMIN_LIMIT = 5;
export const NOTIFY_ADMIN_WINDOW_MS = 60_000;
export const NOTIFY_ADMIN_TITLE_MAX = 100;
export const NOTIFY_ADMIN_BODY_MAX = 500;
export const NOTIFY_ADMIN_RATE_LIMITED = 'NOTIFY_ADMIN_RATE_LIMITED';

/**
 * Tiêu đề do app/web CŨ tự gửi sau khi BE đã tự tạo thông báo tương ứng. Bỏ qua để
 * người nhận không bị 2 bản, và bản của app cũ (không có khoá) không lộ nội dung lên
 * màn hình khoá.
 * - Admin PATCH sự cố => BE báo người báo (incident-update:…); app admin cũ còn gửi
 *   POST /notifications "[Phản hồi sự cố] …".
 * - POST /incidents => BE báo admin (incident:…); app cũ còn gọi notify-admin với
 *   "Sự cố mới: …" (mobile) hoặc "[Báo cáo sự cố] …" (web).
 */
export const LEGACY_INCIDENT_REPLY_PREFIX = '[Phản hồi sự cố]';
export const LEGACY_INCIDENT_REPORT_PREFIXES = [
  'Sự cố mới:',
  '[Báo cáo sự cố]',
] as const;
const startsWithAny = (s: unknown, prefixes: readonly string[]) =>
  typeof s === 'string' && prefixes.some((p) => s.trim().startsWith(p));

const clip = (s: string, max: number) => {
  const t = (s ?? '').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** Dữ liệu tạo thông báo từ server: như DTO của client, thêm phần chỉ server được đặt. */
export type NotificationInput = CreateNotificationDto & {
  link?: string;
  announcementId?: string;
};

/** Thông báo chỉ tạo 1 lần cho mỗi (userId, dedupeKey). */
export interface OnceNotification {
  dto: NotificationInput;
  dedupeKey: string;
}

/** Số thông báo ghi mỗi lệnh khi tạo hàng loạt. */
const BULK_CREATE_SIZE = 1000;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  /** Mốc thời gian các lần gọi notify-admin gần đây, theo người gửi (bộ nhớ trong tiến trình). */
  private readonly notifyAdminHits = new Map<string, number[]>();

  constructor(
    @InjectModel(Notification.name)
    private readonly model: Model<NotificationDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classModel: Model<ClassDocument>,
    @InjectModel(Announcement.name)
    private readonly announcements: Model<AnnouncementDocument>,
    private readonly policy: AccessPolicyService,
    @Optional() private readonly gateway?: ChatGateway,
    @Optional() private readonly push?: PushService,
  ) {}

  async create(dto: NotificationInput) {
    const doc = new this.model({
      ...dto,
      userId: dto.userId ? new Types.ObjectId(dto.userId) : undefined,
    });
    const saved = await doc.save();
    this.emitNew([saved]);
    return saved;
  }

  /**
   * Phát thông báo mới qua socket (xem notification-events.ts) và đưa vào hàng đợi
   * push lên điện thoại. Lỗi phát không làm hỏng việc tạo thông báo: client vẫn thấy
   * khi tải lại danh sách.
   */
  private emitNew(docs: NotificationDocument[]) {
    try {
      this.push?.enqueue(docs);
    } catch (error) {
      this.logger.warn(
        `Không đưa được thông báo vào hàng đợi push: ${(error as Error).message}`,
      );
    }
    const server = this.gateway?.server;
    if (!server) return;
    for (const doc of docs) {
      try {
        const createdAt = (doc as unknown as { createdAt?: Date }).createdAt;
        const payload: NotificationRealtimePayload = {
          _id: doc._id.toString(),
          title: doc.title,
          body: doc.body,
          type: doc.type,
          userId: doc.userId ? doc.userId.toString() : null,
          ...(doc.studentId ? { studentId: doc.studentId.toString() } : {}),
          ...(doc.link ? { link: doc.link } : {}),
          ...(doc.announcementId
            ? { announcementId: doc.announcementId.toString() }
            : {}),
          read: false,
          createdAt: (createdAt ?? new Date()).toISOString(),
        };
        const room = payload.userId
          ? userRoom(payload.userId)
          : AUTHENTICATED_ROOM;
        server.to(room).emit(NOTIFICATION_NEW_EVENT, payload);
      } catch (error) {
        this.logger.warn(
          `Không phát được thông báo ${doc._id.toString()}: ${(error as Error).message}`,
        );
      }
    }
  }

  /**
   * Tạo thông báo đúng 1 lần cho mỗi (userId, dedupeKey), an toàn khi gọi song song
   * hoặc từ nhiều instance. Trả về true nếu lần gọi này thực sự tạo thông báo.
   */
  async createOnce(
    dto: NotificationInput,
    dedupeKey: string,
  ): Promise<boolean> {
    const { filter, update } = this.onceUpsert({ dto, dedupeKey });
    try {
      const res = await this.model
        .updateOne(filter, update, { upsert: true })
        .exec();
      if (res.upsertedCount > 0 && res.upsertedId) {
        const created = await this.model.findById(res.upsertedId).exec();
        if (created) this.emitNew([created]);
      }
      return res.upsertedCount > 0;
    } catch (error) {
      if (isDuplicateKeyError(error)) return false;
      throw error;
    }
  }

  private onceUpsert({ dto, dedupeKey }: OnceNotification) {
    return {
      filter: {
        userId: dto.userId ? new Types.ObjectId(dto.userId) : undefined,
        dedupeKey,
      },
      update: {
        $setOnInsert: {
          title: dto.title,
          body: dto.body,
          type: dto.type,
          read: false,
          ...(dto.studentId
            ? { studentId: new Types.ObjectId(dto.studentId) }
            : {}),
          ...(dto.link ? { link: dto.link } : {}),
          ...(dto.announcementId
            ? { announcementId: new Types.ObjectId(dto.announcementId) }
            : {}),
        },
      },
    };
  }

  /**
   * createOnce cho nhiều thông báo cùng lúc. Trả về mảng cùng thứ tự: true nếu lần gọi này
   * thực sự tạo thông báo đó.
   */
  async createManyOnce(items: OnceNotification[]): Promise<boolean[]> {
    const created = items.map(() => false);
    for (let start = 0; start < items.length; start += BULK_CREATE_SIZE) {
      const ops = items.slice(start, start + BULK_CREATE_SIZE).map((item) => ({
        updateOne: { ...this.onceUpsert(item), upsert: true },
      }));
      let upserted: Record<number, Types.ObjectId>;
      try {
        const res = await this.model.bulkWrite(ops, { ordered: false });
        upserted = res.upsertedIds as Record<number, Types.ObjectId>;
      } catch (error) {
        // Tiến trình khác vừa tạo cùng thông báo: các dòng còn lại vẫn đã được ghi.
        if (!isDuplicateKeyError(error)) throw error;
        upserted =
          (error as { result?: { upsertedIds?: typeof upserted } }).result
            ?.upsertedIds ?? {};
      }
      for (const index of Object.keys(upserted)) {
        created[start + Number(index)] = true;
      }
      const ids = Object.values(upserted);
      if (ids.length > 0) {
        this.emitNew(await this.model.find({ _id: { $in: ids } }).exec());
      }
    }
    return created;
  }

  /** Gỡ thông báo đã tạo bằng createManyOnce khỏi những người này. */
  async removeOnce(
    userIds: Types.ObjectId[],
    dedupeKey: string,
  ): Promise<void> {
    for (let i = 0; i < userIds.length; i += BULK_CREATE_SIZE) {
      await this.model
        .deleteMany({
          userId: { $in: userIds.slice(i, i + BULK_CREATE_SIZE) },
          dedupeKey,
        })
        .exec();
    }
  }

  /** Người dùng đã nhận thông báo có dedupeKey này chưa. */
  async hasDeduped(userId: string, dedupeKey: string): Promise<boolean> {
    const found = await this.model
      .exists({ userId: new Types.ObjectId(userId), dedupeKey })
      .exec();
    return !!found;
  }

  /**
   * Tạo thông báo theo yêu cầu từ client, áp luật theo vai trò người gửi:
   * - Admin: gửi cho 1 người hoặc gửi chung (không userId).
   * - Giáo viên: bắt buộc có userId, người nhận phải là học sinh hoặc phụ huynh.
   * - Học sinh/phụ huynh: chỉ gửi cho chính mình; thiếu userId thì gán = chính họ
   *   (trước đây thiếu userId bị hiểu là gửi cho toàn hệ thống).
   */
  async createFromRequest(dto: CreateNotificationDto, sender: UserDocument) {
    const senderId = sender._id.toString();
    // App hiện loại này là "Thông báo từ trung tâm": chỉ POST /admin/announcements tạo được.
    if (dto.type === 'announcement') dto = { ...dto, type: 'info' };

    switch (sender.role) {
      case UserRole.Admin:
        // App admin cũ gửi lại phản hồi sự cố mà BE đã tự báo: bỏ qua, trả 201.
        if (
          dto.userId &&
          startsWithAny(dto.title, [LEGACY_INCIDENT_REPLY_PREFIX])
        ) {
          return { skipped: true };
        }
        return this.create(dto);

      case UserRole.Teacher: {
        if (!dto.userId) {
          throw new BadRequestException(
            'Giáo viên phải chọn người nhận thông báo',
          );
        }
        const studentId = await this.teacherRecipientStudentId(sender, dto);
        const { studentId: _ignored, ...rest } = dto;
        return this.create(studentId ? { ...rest, studentId } : rest);
      }

      case UserRole.Student:
      case UserRole.Parent:
        if (dto.userId && dto.userId !== senderId) {
          throw new ForbiddenException(
            'Bạn chỉ có thể tạo thông báo cho chính mình',
          );
        }
        return this.create({ ...dto, userId: senderId });

      default:
        throw new ForbiddenException('Không có quyền tạo thông báo');
    }
  }

  /**
   * GV chỉ gửi cho học sinh thuộc lớp mình đang dạy, hoặc phụ huynh của học sinh đó.
   * Người nhận không có / không thuộc phạm vi đều trả cùng một 404 (SEC-04).
   * Trả studentId được phép gắn vào thông báo: chỉ giữ dto.studentId khi đó là chính HS
   * nhận, hoặc con của PH nhận mà GV đang dạy; ngược lại bỏ qua.
   */
  private async teacherRecipientStudentId(
    sender: UserDocument,
    dto: CreateNotificationDto,
  ): Promise<string | undefined> {
    const teacher = toActor(sender);
    const target = await this.userModel
      .findById(dto.userId)
      .select('role childrenIds childEmail')
      .lean()
      .exec();
    if (!target) throw new NotFoundException(NOT_FOUND_MESSAGE);

    if (target.role === UserRole.Student) {
      if (!(await this.policy.isTeacherOfStudent(teacher, target._id))) {
        throw new NotFoundException(NOT_FOUND_MESSAGE);
      }
      return dto.studentId && sameId(dto.studentId, target._id)
        ? (toIdString(target._id) ?? undefined)
        : undefined;
    }

    if (target.role === UserRole.Parent) {
      const childIds = await this.policy.getChildIds(toActor(target));
      const taught: string[] = [];
      for (const id of childIds) {
        if (await this.policy.isTeacherOfStudent(teacher, id)) taught.push(id);
      }
      if (taught.length === 0) throw new NotFoundException(NOT_FOUND_MESSAGE);
      return dto.studentId && taught.some((id) => sameId(id, dto.studentId))
        ? (toIdString(dto.studentId) ?? undefined)
        : undefined;
    }

    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  /**
   * Trả thông báo theo góc nhìn của 1 người: thông báo chung có `read` = người này
   * đã đọc chưa (theo readBy). Không bao giờ trả readBy ra ngoài (lộ ai đã đọc).
   */
  private viewFor<
    T extends {
      userId?: Types.ObjectId | null;
      read?: boolean;
      readBy?: Types.ObjectId[];
    },
  >(doc: T, userId: Types.ObjectId): Omit<T, 'readBy'> & { read: boolean } {
    const { readBy, ...rest } = doc;
    const read = doc.userId
      ? !!doc.read
      : (readBy ?? []).some((id) => id.equals(userId));
    return { ...rest, read };
  }

  /** PH xem theo con: thông báo của em này và thông báo không gắn với em nào. */
  private aboutStudent(studentId?: string) {
    return studentId
      ? { studentId: { $in: [new Types.ObjectId(studentId), null] } }
      : {};
  }

  /** Có `limit` hoặc `before` thì trả `{items, nextCursor}`, không thì trả mảng như cũ. */
  async listForUser(user: UserDocument, query: ListNotificationsDto = {}) {
    const older = olderThan(query.before);
    const size = pageSizeOf(query);
    const docs = await this.model
      .find({
        $or: [
          { userId: user._id, ...older },
          { userId: null, ...older },
        ],
        ...this.aboutStudent(query.studentId),
      })
      .sort(NEWEST_FIRST)
      .limit(size + 1)
      .lean()
      .exec();
    const { items, nextCursor } = toPage(docs, size);
    const views = items.map((d) => this.viewFor(d, user._id));
    return isPaged(query) ? { items: views, nextCursor } : views;
  }

  /** Số chưa đọc, kể cả thông báo chung. `byStudent`: phần gắn với từng HS (app PH có nhiều con). */
  async unreadCount(
    user: UserDocument,
  ): Promise<{ count: number; byStudent: Record<string, number> }> {
    const rows = await this.model
      .aggregate<{ _id: Types.ObjectId | null; count: number }>([
        {
          $match: {
            $or: [
              { userId: user._id, read: { $ne: true } },
              { userId: null, readBy: { $ne: user._id } },
            ],
          },
        },
        { $group: { _id: '$studentId', count: { $sum: 1 } } },
      ])
      .exec();
    return {
      count: rows.reduce((sum, r) => sum + r.count, 0),
      byStudent: Object.fromEntries(
        rows.filter((r) => r._id).map((r) => [String(r._id), r.count]),
      ),
    };
  }

  /**
   * Tìm thông báo mà người dùng nhìn thấy được (của riêng họ hoặc thông báo chung).
   * Thông báo của người khác trả 404 như không tồn tại, để không lộ id hợp lệ.
   */
  private async findVisible(id: string, user: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Thông báo không tồn tại');
    }
    const doc = await this.model.findById(id).exec();
    if (!doc) throw new NotFoundException('Thông báo không tồn tại');
    if (doc.userId && !doc.userId.equals(user._id)) {
      throw new NotFoundException('Thông báo không tồn tại');
    }
    return doc;
  }

  async markRead(id: string, user: UserDocument) {
    const doc = await this.findVisible(id, user);
    if (!doc.userId) {
      // Thông báo chung: ghi nhận riêng người này đã đọc (BE-18).
      const updated = await this.model
        .findByIdAndUpdate(
          doc._id,
          { $addToSet: { readBy: user._id } },
          { new: true },
        )
        .lean()
        .exec();
      if (!updated) throw new NotFoundException('Thông báo không tồn tại');
      return this.viewFor(updated, user._id);
    }
    if (!doc.read) {
      if (doc.announcementId) {
        await this.recordAnnouncementRead(user, [doc.announcementId]);
      }
      doc.read = true;
      await doc.save();
    }
    return this.viewFor(doc.toObject(), user._id);
  }

  /** Ghi trước khi đánh dấu thông báo đã đọc: dừng giữa chừng thì lần đọc sau vẫn ghi bù được. */
  private async recordAnnouncementRead(
    user: UserDocument,
    announcementIds: Types.ObjectId[],
  ): Promise<void> {
    await this.announcements
      .updateMany(
        { _id: { $in: announcementIds } },
        { $addToSet: { readBy: user._id } },
        { timestamps: false },
      )
      .exec();
  }

  async markAllRead(user: UserDocument, studentId?: string) {
    const scope = this.aboutStudent(studentId);
    const unread = await this.model
      .find({
        userId: user._id,
        read: { $ne: true },
        type: 'announcement',
        ...scope,
      })
      .select('announcementId')
      .lean()
      .exec();
    const announcementIds = unread.flatMap((n) => n.announcementId ?? []);
    if (announcementIds.length > 0) {
      await this.recordAnnouncementRead(user, announcementIds);
    }
    // Thông báo riêng của người gọi + đánh dấu riêng người gọi đã đọc mọi thông báo chung.
    await Promise.all([
      this.model
        .updateMany(
          { userId: user._id, read: { $ne: true }, ...scope },
          { read: true },
        )
        .exec(),
      this.model
        .updateMany(
          { userId: null, readBy: { $ne: user._id }, ...scope },
          { $addToSet: { readBy: user._id } },
        )
        .exec(),
    ]);
    return { message: 'Đã đánh dấu tất cả thông báo là đã đọc' };
  }

  async remove(id: string, user: UserDocument) {
    const doc = await this.findVisible(id, user);
    if (!doc.userId && user.role !== UserRole.Admin) {
      throw new ForbiddenException('Chỉ admin được xoá thông báo chung');
    }
    await doc.deleteOne();
    return { message: 'Xóa thông báo thành công' };
  }

  async removeAll(user: UserDocument, studentId?: string) {
    // Chỉ xoá thông báo riêng của người gọi, không đụng thông báo chung.
    await this.model
      .deleteMany({ userId: user._id, ...this.aboutStudent(studentId) })
      .exec();
    return { message: 'Xóa tất cả thông báo thành công' };
  }

  /**
   * Route notify-admin của app cũ: học sinh / phụ huynh / GV gửi tin cho mọi admin.
   * Giới hạn theo người gửi, cắt ngắn nội dung, bỏ userId/studentId do client gửi, và
   * gắn khoá admin-report:… để push chỉ hiện câu chung trên màn hình khoá.
   */
  async notifyAdminsFromUser(dto: CreateNotificationDto, sender: UserDocument) {
    this.takeNotifyAdminSlot(sender._id.toString());
    // App cũ báo lại sự cố mà POST /incidents đã tự báo admin: không tạo bản trùng.
    if (startsWithAny(dto.title, LEGACY_INCIDENT_REPORT_PREFIXES)) {
      return { message: 'Gửi thông báo cho Admin thành công', count: 0 };
    }
    return this.notifyAdmins(
      {
        title: clip(dto.title, NOTIFY_ADMIN_TITLE_MAX) || 'Báo cáo mới',
        body: clip(dto.body, NOTIFY_ADMIN_BODY_MAX),
        type: dto.type ? clip(dto.type, 30) : undefined,
      },
      {
        dedupeKey: `${ADMIN_REPORT_KEY_PREFIX}${sender._id.toString()}:${new Types.ObjectId().toString()}`,
      },
    );
  }

  private takeNotifyAdminSlot(senderId: string) {
    const now = Date.now();
    const since = now - NOTIFY_ADMIN_WINDOW_MS;
    // Dọn người gửi đã hết cửa sổ để Map không phình.
    for (const [id, hits] of this.notifyAdminHits) {
      if (hits[hits.length - 1] <= since) this.notifyAdminHits.delete(id);
    }
    const hits = (this.notifyAdminHits.get(senderId) ?? []).filter(
      (t) => t > since,
    );
    if (hits.length >= NOTIFY_ADMIN_LIMIT) {
      const retryAfter = Math.max(
        1,
        Math.ceil((hits[0] + NOTIFY_ADMIN_WINDOW_MS - now) / 1000),
      );
      this.notifyAdminHits.set(senderId, hits);
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          code: NOTIFY_ADMIN_RATE_LIMITED,
          message: `Bạn gửi quá nhiều lần. Thử lại sau ${retryAfter} giây.`,
          retryAfter,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    hits.push(now);
    this.notifyAdminHits.set(senderId, hits);
  }

  /** Báo mọi admin nhiều thông báo cùng lúc, mỗi dedupeKey 1 lần cho mỗi admin. */
  async notifyAdminsMany(items: OnceNotification[]): Promise<void> {
    if (items.length === 0) return;
    const admins = await this.userModel
      .find({ role: UserRole.Admin, ...NOT_ARCHIVED })
      .select('_id')
      .lean()
      .exec();
    await this.createManyOnce(
      items.flatMap(({ dto, dedupeKey }) =>
        admins.map((admin) => ({
          dto: { ...dto, userId: admin._id.toString() },
          dedupeKey,
        })),
      ),
    );
  }

  async notifyAdmins(
    dto: Omit<CreateNotificationDto, 'userId'>,
    options?: { dedupeKey?: string },
  ) {
    // 1. Tìm tất cả users có quyền Admin
    const admins = await this.userModel
      .find({ role: UserRole.Admin, ...NOT_ARCHIVED })
      .exec();

    if (!admins || admins.length === 0) {
      return { message: 'Không có Admin nào trong hệ thống để nhận thông báo' };
    }

    if (options?.dedupeKey) {
      const results = await Promise.all(
        admins.map((admin) =>
          this.createOnce(
            { ...dto, userId: admin._id.toString() },
            options.dedupeKey!,
          ),
        ),
      );
      return {
        message: 'Gửi thông báo cho Admin thành công',
        count: results.filter(Boolean).length,
      };
    }

    // 2. Tạo mảng dữ liệu thông báo cho từng Admin
    const notificationsToInsert = admins.map((admin) => ({
      ...dto,
      userId: admin._id,
    }));

    // 3. Insert tất cả vào Database cùng 1 lúc (Dùng insertMany cho nhẹ server)
    const inserted = await this.model.insertMany(notificationsToInsert);
    this.emitNew(inserted as unknown as NotificationDocument[]);

    return {
      message: 'Gửi thông báo cho Admin thành công',
      count: admins.length,
    };
  }

  async notifyMakeUpClass(dto: {
    classId: string;
    className: string;
    subject: string;
    date: string;
    startTime: string;
    endTime: string;
    room: string;
  }) {
    const { classId, className, subject, date, startTime, endTime, room } = dto;

    // 1. Lấy thông tin lớp học
    const classInfo = await this.classModel.findById(classId).exec();
    if (!classInfo) {
      return { message: 'Lớp học không tồn tại' };
    }

    // 2. Thu thập danh sách userIds cần thông báo
    const userIdsSet = new Set<string>();

    // - Giáo viên dạy lớp
    if (classInfo.teacherId) {
      userIdsSet.add(classInfo.teacherId.toString());
    }

    // - Học sinh trong lớp
    const studentIds = classInfo.studentIds || [];
    studentIds.forEach((id) => userIdsSet.add(id.toString()));

    // - Phụ huynh của học sinh trong lớp
    if (studentIds.length > 0) {
      const studentIdsStrings = studentIds.map((id) => id.toString());
      const parents = await this.userModel
        .find({
          role: UserRole.Parent,
          childrenIds: { $in: studentIdsStrings },
        })
        .exec();

      parents.forEach((parent) => userIdsSet.add(parent._id.toString()));
    }

    const uniqueUserIds = Array.from(userIdsSet);

    if (uniqueUserIds.length === 0) {
      return { message: 'Không có người dùng nào liên quan để gửi thông báo' };
    }

    // 3. Tạo payload thông báo
    const body = `Lịch học bù lớp ${className} môn ${subjectName(subject)} sẽ diễn ra vào ngày ${date} lúc ${startTime}-${endTime} tại phòng ${room}.`;

    // 4. Chuẩn bị dữ liệu để insertMany
    const notificationsToInsert = uniqueUserIds.map((userId) => ({
      userId: new Types.ObjectId(userId),
      title: '[Thông báo] Lịch học bù mới',
      body,
      type: 'info',
      read: false,
    }));

    // 5. Lưu hàng loạt vào database
    const inserted = await this.model.insertMany(notificationsToInsert);
    this.emitNew(inserted as unknown as NotificationDocument[]);

    return {
      message: 'Gửi thông báo lịch học bù thành công',
      count: uniqueUserIds.length,
    };
  }
}
