import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type MessageDocument = HydratedDocument<Message>;

@Schema({ timestamps: true })
export class Message {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  senderId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  receiverId: Types.ObjectId;

  @Prop({ required: true })
  content: string;

  @Prop({ default: false })
  isRead: boolean;
}

export const MessageSchema = SchemaFactory.createForClass(Message);

/**
 * Hội thoại giữa 2 người (GET /chat/messages?with=) và nhánh "mình gửi" của
 * GET /chat/conversations: lọc theo cặp người gửi/nhận, sắp theo thời gian.
 */
MessageSchema.index(
  { senderId: 1, receiverId: 1, createdAt: -1 },
  { name: 'msg_pair_time' },
);
/** Nhánh "mình nhận" của conversations, đếm chưa đọc và mark-as-read (receiverId + isRead + senderId). */
MessageSchema.index(
  { receiverId: 1, isRead: 1, senderId: 1 },
  { name: 'msg_unread' },
);
