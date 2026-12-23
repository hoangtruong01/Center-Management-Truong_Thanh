import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Notification,
  NotificationDocument,
  NotificationSchema,
} from './schemas/notification.schema';
import { CreateNotificationDto } from './dto/create-notification.dto';
import { User, UserDocument, UserSchema } from '../users/schemas/user.schema';
import { UserRole } from '../common/enums/role.enum';
import { ClassEntity, ClassDocument, ClassSchema } from '../classes/schemas/class.schema';

import { UsersModule } from '../users/users.module';
import { isDuplicateKeyError } from '../utils/mongo-errors';

@Injectable()
export class NotificationsService {
  constructor(
    @InjectModel(Notification.name)
    private readonly model: Model<NotificationDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classModel: Model<ClassDocument>,
  ) { }

  async create(dto: CreateNotificationDto) {
    const doc = new this.model({
      ...dto,
      userId: dto.userId ? new Types.ObjectId(dto.userId) : undefined,
    });
    return doc.save();
  }

  /**
   * Tạo thông báo đúng 1 lần cho mỗi (userId, dedupeKey), an toàn khi gọi song song
   * hoặc từ nhiều instance. Trả về true nếu lần gọi này thực sự tạo thông báo.
   */
  async createOnce(
    dto: CreateNotificationDto,
    dedupeKey: string,
  ): Promise<boolean> {
    const userId = dto.userId ? new Types.ObjectId(dto.userId) : undefined;
    try {
      const res = await this.model
        .updateOne(
          { userId, dedupeKey },
          {
            $setOnInsert: {
              title: dto.title,
              body: dto.body,
              type: dto.type,
              read: false,
              ...(dto.studentId
                ? { studentId: new Types.ObjectId(dto.studentId) }
                : {}),
            },
          },
          { upsert: true },
        )
        .exec();
      return res.upsertedCount > 0;
    } catch (error) {
      if (isDuplicateKeyError(error)) return false;
      throw error;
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

    switch (sender.role) {
      case UserRole.Admin:
        return this.create(dto);

      case UserRole.Teacher: {
        if (!dto.userId) {
          throw new BadRequestException(
            'Giáo viên phải chọn người nhận thông báo',
          );
        }
        const target = await this.userModel
          .findById(dto.userId)
          .select('role')
          .lean()
          .exec();
        if (
          !target ||
          (target.role !== UserRole.Student && target.role !== UserRole.Parent)
        ) {
          throw new ForbiddenException(
            'Giáo viên chỉ gửi thông báo cho học sinh hoặc phụ huynh',
          );
        }
        return this.create(dto);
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

  listForUser(user: UserDocument) {
    return this.model
      .find({ $or: [{ userId: user._id }, { userId: null }] })
      .sort({ createdAt: -1 })
      .exec();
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
    // Thông báo chung dùng chung 1 cờ read: không cho 1 người đánh dấu thay cả hệ thống.
    // Trạng thái đã đọc riêng từng người cho thông báo chung cần đổi schema (backlog).
    if (!doc.userId) return doc;
    if (!doc.read) {
      doc.read = true;
      await doc.save();
    }
    return doc;
  }

  async markAllRead(user: UserDocument) {
    // Chỉ thông báo riêng của người gọi; thông báo chung không bị đổi cờ cho người khác.
    await this.model
      .updateMany({ userId: user._id, read: false }, { read: true })
      .exec();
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

  async removeAll(user: UserDocument) {
    // Chỉ xoá thông báo riêng của người gọi, không đụng thông báo chung.
    await this.model.deleteMany({ userId: user._id }).exec();
    return { message: 'Xóa tất cả thông báo thành công' };
  }

  async notifyAdmins(
    dto: Omit<CreateNotificationDto, 'userId'>,
    options?: { dedupeKey?: string },
  ) {
    // 1. Tìm tất cả users có quyền Admin
    const admins = await this.userModel.find({ role: UserRole.Admin }).exec();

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
    const notificationsToInsert = admins.map(admin => ({
      ...dto,
      userId: admin._id,
    }));

    // 3. Insert tất cả vào Database cùng 1 lúc (Dùng insertMany cho nhẹ server)
    await this.model.insertMany(notificationsToInsert);

    return {
      message: 'Gửi thông báo cho Admin thành công',
      count: admins.length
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
    studentIds.forEach(id => userIdsSet.add(id.toString()));

    // - Phụ huynh của học sinh trong lớp
    if (studentIds.length > 0) {
      const studentIdsStrings = studentIds.map(id => id.toString());
      const parents = await this.userModel.find({
        role: UserRole.Parent,
        childrenIds: { $in: studentIdsStrings }
      }).exec();

      parents.forEach(parent => userIdsSet.add(parent._id.toString()));
    }

    const uniqueUserIds = Array.from(userIdsSet);

    if (uniqueUserIds.length === 0) {
      return { message: 'Không có người dùng nào liên quan để gửi thông báo' };
    }

    // 3. Tạo payload thông báo
    const body = `Lịch học bù lớp ${className} môn ${subject} sẽ diễn ra vào ngày ${date} lúc ${startTime}-${endTime} tại phòng ${room}.`;

    // 4. Chuẩn bị dữ liệu để insertMany
    const notificationsToInsert = uniqueUserIds.map(userId => ({
      userId: new Types.ObjectId(userId),
      title: '[Thông báo] Lịch học bù mới',
      body,
      type: 'info',
      read: false,
    }));

    // 5. Lưu hàng loạt vào database
    await this.model.insertMany(notificationsToInsert);

    return {
      message: 'Gửi thông báo lịch học bù thành công',
      count: uniqueUserIds.length
    };
  }
}