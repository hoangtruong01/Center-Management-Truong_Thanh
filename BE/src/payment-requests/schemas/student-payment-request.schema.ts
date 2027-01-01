import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type StudentPaymentRequestDocument =
  HydratedDocument<StudentPaymentRequest>;

export enum StudentPaymentRequestStatus {
  PENDING = 'pending',
  PAID = 'paid',
  OVERDUE = 'overdue',
  CANCELLED = 'cancelled',
  /** FIN-04: admin miễn. `finalAmount` giữ số trước khi miễn, không được cộng vào số phải thu. */
  WAIVED = 'waived',
}

export const CHARGE_ACTIONS = ['adjust', 'waive', 'unwaive', 'extend'] as const;
export type ChargeAction = (typeof CHARGE_ACTIONS)[number];

/**
 * FIN-04: một lần admin sửa khoản thu. `from`, `to` là số tiền; với `extend` là hạn nộp (`from` null
 * nếu trước đó không có hạn).
 */
export interface ChargeAdjustment {
  action: ChargeAction;
  at: Date;
  by: Types.ObjectId;
  from: number | Date | null;
  to: number | Date;
  reason: string;
}

@Schema({ timestamps: true })
export class StudentPaymentRequest {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'ClassPaymentRequest',
    required: true,
    index: true,
  })
  classPaymentRequestId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ClassEntity', required: true })
  classId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, index: true })
  studentId: Types.ObjectId;

  // Snapshot student info
  @Prop({ required: true })
  studentName: string;

  @Prop()
  studentCode?: string;

  // Snapshot class info
  @Prop({ required: true })
  className: string;

  @Prop()
  classSubject?: string;

  // Snapshot request info
  @Prop({ required: true })
  title: string;

  @Prop()
  description?: string;

  @Prop()
  dueDate?: Date;

  // Pricing with scholarship
  @Prop({ required: true })
  baseAmount: number;

  @Prop({ default: 0 })
  scholarshipPercent: number;

  /** Mã loại cũ (teacher_child…), chỉ có khi loại có mã. */
  @Prop()
  scholarshipType?: string;

  // FIN-13: học bổng đã áp dụng lúc tạo hoặc lúc tính lại khoản này.
  @Prop({ type: MongooseSchema.Types.ObjectId })
  scholarshipId?: Types.ObjectId;

  @Prop({ type: String, enum: ['percent', 'amount'] })
  scholarshipMode?: 'percent' | 'amount';

  @Prop()
  scholarshipTypeName?: string;

  @Prop({ default: 0 })
  discountAmount: number;

  @Prop({ required: true })
  finalAmount: number;

  @Prop({ default: 'VND' })
  currency: string;

  // Status
  @Prop({
    type: String,
    enum: StudentPaymentRequestStatus,
    default: StudentPaymentRequestStatus.PENDING,
  })
  status: StudentPaymentRequestStatus;

  @Prop()
  paidAt?: Date;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Payment' })
  paymentId?: Types.ObjectId;

  // FIN-01: ai huỷ, lúc nào, lý do
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  cancelledBy?: Types.ObjectId;

  @Prop()
  cancelledAt?: Date;

  @Prop()
  cancelReason?: string;

  /** FIN-04: admin đã sửa số tiền, nên đổi học bổng không tính lại khoản này. */
  @Prop({ default: false })
  adjusted: boolean;

  /** FIN-04: lịch sử sửa, cũ trước. Có lý do nên mặc định không đọc ra; chỉ API của admin xin thêm. */
  @Prop({
    type: [
      {
        _id: false,
        action: { type: String, enum: CHARGE_ACTIONS },
        at: Date,
        by: { type: MongooseSchema.Types.ObjectId, ref: 'User' },
        from: MongooseSchema.Types.Mixed,
        to: MongooseSchema.Types.Mixed,
        reason: String,
      },
    ],
    default: undefined,
    select: false,
  })
  adjustments?: ChargeAdjustment[];
}

export const StudentPaymentRequestSchema = SchemaFactory.createForClass(
  StudentPaymentRequest,
);
StudentPaymentRequestSchema.index({ studentId: 1, status: 1 });
