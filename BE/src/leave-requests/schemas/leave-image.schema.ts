import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type LeaveImageDocument = HydratedDocument<LeaveImage>;

/** Ảnh kèm đơn xin nghỉ. File nằm ngoài /uploads, chỉ xem được qua GET /leave-requests/images/:id. */
@Schema({ timestamps: true })
export class LeaveImage {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  ownerId: Types.ObjectId;

  /** Lần gửi đơn đã dùng ảnh này. null: đã tải lên mà chưa gửi đơn, bị dọn sau 24 giờ. */
  @Prop({ type: MongooseSchema.Types.ObjectId, default: null })
  submissionId: Types.ObjectId | null;

  /** Tên file trên đĩa, do server đặt. Không trả về client. */
  @Prop({ required: true })
  storedName: string;

  @Prop({ required: true })
  originalName: string;

  @Prop({ required: true })
  mimeType: string;

  @Prop({ required: true })
  size: number;

  createdAt?: Date;
}

export const LeaveImageSchema = SchemaFactory.createForClass(LeaveImage);
LeaveImageSchema.index({ ownerId: 1, submissionId: 1 });
LeaveImageSchema.index({ submissionId: 1, createdAt: 1 });
