import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type PushTokenDocument = HydratedDocument<PushToken>;

export const PUSH_PLATFORMS = ['ios', 'android'] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

/** Expo push token của 1 thiết bị. Mỗi token thuộc đúng 1 người dùng (người đăng nhập gần nhất). */
@Schema({ timestamps: true })
export class PushToken {
  @Prop({ required: true, unique: true })
  token: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, index: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true, enum: PUSH_PLATFORMS })
  platform: PushPlatform;

  @Prop()
  deviceId?: string;

  /** Lần gần nhất app đăng ký lại token (mỗi lần mở app / đăng nhập). */
  @Prop({ default: () => new Date() })
  lastSeenAt: Date;
}

export const PushTokenSchema = SchemaFactory.createForClass(PushToken);
