import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { UserRole } from '../../common/enums/role.enum';

export type AnnouncementDocument = HydratedDocument<Announcement>;

export const ANNOUNCEMENT_ROLES = [
  UserRole.Teacher,
  UserRole.Student,
  UserRole.Parent,
] as const;
export type AnnouncementRole = (typeof ANNOUNCEMENT_ROLES)[number];

export const ANNOUNCEMENT_SCOPES = ['all', 'branch', 'class'] as const;
export type AnnouncementScope = (typeof ANNOUNCEMENT_SCOPES)[number];

/**
 * NTF-20: một lần trung tâm gửi thông báo. `_id` suy ra từ requestId của máy khách nên gửi lại không
 * tạo được bản thứ hai. Giữ cả tên để cơ sở, lớp, tài khoản bị xoá sau này lịch sử vẫn đọc được.
 */
@Schema({ timestamps: true, versionKey: false })
export class Announcement {
  @Prop({ type: String, required: true })
  title: string;

  @Prop({ type: String, required: true })
  body: string;

  @Prop({ type: [String], enum: ANNOUNCEMENT_ROLES, required: true })
  roles: AnnouncementRole[];

  @Prop({ type: String, enum: ANNOUNCEMENT_SCOPES, required: true })
  scope: AnnouncementScope;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Branch' })
  branchId?: Types.ObjectId;

  @Prop({ type: String })
  branchName?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ClassEntity' })
  classId?: Types.ObjectId;

  @Prop({ type: String })
  className?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  sentById: Types.ObjectId;

  @Prop({ type: String })
  sentByName: string;

  /** Chốt lúc bấm gửi: dừng giữa chừng thì gửi tiếp đúng những người này. */
  @Prop({
    type: [{ type: MongooseSchema.Types.ObjectId, ref: 'User' }],
    select: false,
  })
  recipients: Types.ObjectId[];

  @Prop({ type: Number, required: true })
  recipientCount: number;

  /** Lưu ở đây chứ không đếm từ thông báo, vì người nhận xoá được thông báo của mình. */
  @Prop({
    type: [{ type: MongooseSchema.Types.ObjectId, ref: 'User' }],
    select: false,
  })
  readBy: Types.ObjectId[];

  /** null: chưa ghi đủ người nhận. */
  @Prop({ type: Date, default: null })
  deliveredAt: Date | null;

  @Prop({ type: Date, default: null })
  recalledAt: Date | null;
}

export const AnnouncementSchema = SchemaFactory.createForClass(Announcement);

/** Lịch sử gửi, mới nhất trước, tải theo con trỏ. */
AnnouncementSchema.index({ createdAt: -1, _id: -1 }, { name: 'newest' });
