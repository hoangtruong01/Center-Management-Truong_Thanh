import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { UserRole } from '../../common/enums/role.enum';

export type InviteTokenDocument = HydratedDocument<InviteToken>;

@Schema({ timestamps: true })
export class InviteToken {
  @Prop({ required: true, unique: true, index: true })
  token: string;

  @Prop({ required: true, enum: UserRole, type: String })
  role: UserRole;

  @Prop({ required: false })
  classId?: string;

  @Prop({ required: true })
  branchId: string;

  @Prop({ required: true })
  expiredAt: Date;

  @Prop({ required: false })
  usedAt?: Date;

  /** DAT-01: giữ chỗ khi đang đăng ký; quá INVITE_RESERVATION_MS thì coi như nhả. */
  @Prop({ required: false, type: Date, default: null })
  reservedAt?: Date | null;

  @Prop({ required: true })
  createdBy: string;
}

export const InviteTokenSchema = SchemaFactory.createForClass(InviteToken);

/** DAT-01: lời mời hết hạn được TTL xoá sau 30 ngày. */
export const INVITE_TTL_INDEX_NAME = 'invite_expired_ttl';
InviteTokenSchema.index(
  { expiredAt: 1 },
  { name: INVITE_TTL_INDEX_NAME, expireAfterSeconds: 30 * 24 * 60 * 60 },
);
