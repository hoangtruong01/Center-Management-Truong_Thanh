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

  @Prop({ default: false })
  read: boolean;

  /**
   * Học sinh mà thông báo nói tới (điểm danh, điểm, học phí, huỷ/bù buổi).
   * App phụ huynh lọc theo con đang chọn; không có field này thì hiển thị ở mọi con.
   */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  studentId?: Types.ObjectId;

  /**
   * Khoá chống gửi trùng, do server đặt (không nhận từ client).
   * Vd "attendance:absent:<sessionId>:<studentId>".
   */
  @Prop()
  dedupeKey?: string;
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);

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
