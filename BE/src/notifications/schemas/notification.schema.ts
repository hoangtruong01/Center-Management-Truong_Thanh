import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type NotificationDocument = HydratedDocument<Notification>;

@Schema({ timestamps: true })
export class Notification {
  @Prop({ required: true })
  title: string;

  @Prop({ required: true })
  body: string;

  @Prop()
  type?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  userId?: Types.ObjectId;

  /** Trạng thái đã đọc của thông báo riêng. Thông báo chung không dùng cờ này (xem readBy). */
  @Prop({ default: false })
  read: boolean;

  /**
   * Chỉ dùng cho thông báo chung (không userId): danh sách người đã đọc. API trả về
   * `read` tính theo người gọi và không bao giờ trả field này ra ngoài.
   */
  @Prop({
    type: [{ type: MongooseSchema.Types.ObjectId, ref: 'User' }],
    default: undefined,
  })
  readBy?: Types.ObjectId[];

  /**
   * Học sinh mà thông báo nói tới (điểm danh, điểm, học phí, huỷ/bù buổi).
   * App phụ huynh lọc theo con đang chọn; không có field này thì hiển thị ở mọi con.
   */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  studentId?: Types.ObjectId;

  /**
   * Màn hình app mở khi bấm vào thông báo, vd "/assignments/<assignmentId>".
   * Do server đặt (không nhận từ client). Không có thì app mở danh sách thông báo.
   */
  @Prop()
  link?: string;

  /** Thông báo từ trung tâm (type 'announcement', NTF-20). Do server đặt. */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Announcement' })
  announcementId?: Types.ObjectId;

  /**
   * Khoá chống gửi trùng, do server đặt (không nhận từ client).
   * Vd "attendance:absent:<sessionId>:<studentId>".
   */
  @Prop()
  dedupeKey?: string;
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);

/** Danh sách của một người, mới nhất trước, tải theo con trỏ (NTF-02). */
NotificationSchema.index(
  { userId: 1, createdAt: -1, _id: -1 },
  { name: 'user_newest' },
);

/** Mỗi người nhận chỉ có 1 thông báo cho mỗi dedupeKey. */
export const NOTIFICATION_DEDUPE_INDEX_NAME = 'uniq_user_dedupe_key';
NotificationSchema.index(
  { userId: 1, dedupeKey: 1 },
  {
    unique: true,
    name: NOTIFICATION_DEDUPE_INDEX_NAME,
    partialFilterExpression: { dedupeKey: { $exists: true } },
  },
);
