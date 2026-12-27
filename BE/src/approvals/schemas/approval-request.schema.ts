import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type ApprovalRequestDocument = HydratedDocument<ApprovalRequest>;

export enum ApprovalType {
  Register = 'register',
  LinkParent = 'link_parent',
  PasswordReset = 'password_reset',
  Contact = 'contact',
  ClassTransfer = 'class_transfer',
}

export enum ApprovalStatus {
  Pending = 'pending',
  /** Chuyển lớp: một admin đang duyệt. API trả ra ngoài là 'pending'. */
  Processing = 'processing',
  Approved = 'approved',
  Rejected = 'rejected',
  /** Liên hệ, quên mật khẩu: admin đã xử lý xong. */
  Resolved = 'resolved',
}

@Schema({ timestamps: true })
export class ApprovalRequest {
  @Prop({ required: true, enum: ApprovalType, type: String })
  type: ApprovalType;

  @Prop()
  userId?: string;

  @Prop({
    required: true,
    enum: ApprovalStatus,
    type: String,
    default: ApprovalStatus.Pending,
  })
  status: ApprovalStatus;

  /** Admin đã xử lý (duyệt, từ chối hoặc đóng yêu cầu). */
  @Prop()
  approvedBy?: string;

  @Prop()
  resolvedAt?: Date;

  /** Ghi chú xử lý, hoặc lý do từ chối đăng ký. */
  @Prop()
  note?: string;

  /** Lúc bắt đầu duyệt (status = processing). Quá hạn giữ chỗ thì admin khác duyệt lại được. */
  @Prop()
  processingAt?: Date;

  @Prop({ type: MongooseSchema.Types.Mixed })
  metadata?: Record<string, any>;
}

export const ApprovalRequestSchema =
  SchemaFactory.createForClass(ApprovalRequest);

// Hàng duyệt của admin: lọc theo loại, trạng thái, mới nhất trước.
ApprovalRequestSchema.index({ type: 1, status: 1, createdAt: -1 });
/** Mỗi HS chỉ có một yêu cầu chuyển lớp đang duyệt: hai bên cùng chạy có thể làm HS mất cả hai lớp. */
export const TRANSFER_CLAIM_INDEX_NAME = 'uniq_processing_transfer_per_student';
ApprovalRequestSchema.index(
  { 'metadata.studentId': 1 },
  {
    unique: true,
    name: TRANSFER_CLAIM_INDEX_NAME,
    partialFilterExpression: {
      type: ApprovalType.ClassTransfer,
      status: ApprovalStatus.Processing,
    },
  },
);
