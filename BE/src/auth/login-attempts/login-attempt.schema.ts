import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/**
 * SEC-03 (3.3): đếm lần đăng nhập sai theo email (đã chuẩn hoá), dùng chung mọi IP
 * và mọi instance BE. Email không tồn tại cũng có bản ghi (không lộ ai có tài khoản).
 */
@Schema({ collection: 'login_attempts', versionKey: false })
export class LoginAttempt {
  @Prop({ required: true, unique: true })
  key: string;

  @Prop({ default: 0 })
  failures: number;

  /** Thời điểm lần sai đầu của cửa sổ đếm hiện tại. */
  @Prop()
  windowStart?: Date;

  @Prop()
  lockedUntil?: Date;

  /** TTL: bản ghi tự xoá khi không còn tác dụng. */
  @Prop({ required: true })
  expiresAt: Date;
}

export type LoginAttemptDocument = HydratedDocument<LoginAttempt>;
export const LoginAttemptSchema = SchemaFactory.createForClass(LoginAttempt);
LoginAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
