import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

/**
 * DAT-08: mỗi lần đăng nhập trên một thiết bị là một bản ghi. Chỉ lưu mã (jti) của token,
 * không lưu token.
 */
@Schema({ collection: 'refresh_tokens', versionKey: false })
export class RefreshSession {
  /** Mã phiên (sid) trong token; phiên bị đăng xuất bằng token kiểu cũ thì là hash của token. */
  @Prop({ type: String, required: true })
  _id: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** Token duy nhất còn hiệu lực của phiên. */
  @Prop()
  current?: string;

  /** Token đã đổi lấy `current`. */
  @Prop()
  previous?: string;

  /** Lúc cấp `current`. */
  @Prop()
  rotatedAt?: Date;

  @Prop()
  revokedAt?: Date;

  /** TTL: hạn của token cấp sau cùng. Phiên bị thu hồi cũng giữ tới lúc này. */
  @Prop({ required: true })
  expiresAt: Date;
}

export type RefreshSessionDocument = HydratedDocument<RefreshSession>;
export const RefreshSessionSchema =
  SchemaFactory.createForClass(RefreshSession);
RefreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
