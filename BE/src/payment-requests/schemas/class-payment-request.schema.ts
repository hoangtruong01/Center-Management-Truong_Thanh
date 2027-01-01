import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type ClassPaymentRequestDocument = HydratedDocument<ClassPaymentRequest>;

export enum ClassPaymentRequestStatus {
  ACTIVE = 'active',
  CANCELLED = 'cancelled',
  PENDING_EXCEPTION = 'pending_exception',
}

export type FinancialRiskLevel = 'green' | 'yellow' | 'red';

@Schema({ timestamps: true })
export class ClassPaymentRequest {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'ClassEntity',
    required: true,
    index: true,
  })
  classId: Types.ObjectId;

  @Prop({ required: true })
  title: string;

  @Prop()
  description?: string;

  @Prop({ required: true })
  amount: number;

  @Prop({ default: 'VND' })
  currency: string;

  @Prop()
  dueDate?: Date;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;

  @Prop({
    type: String,
    enum: ClassPaymentRequestStatus,
    default: ClassPaymentRequestStatus.ACTIVE,
  })
  status: ClassPaymentRequestStatus;

  // Snapshot class info
  @Prop({ required: true })
  className: string;

  @Prop()
  classSubject?: string;

  // Stats (updated when payments are made)
  @Prop({ default: 0 })
  totalStudents: number;

  @Prop({ default: 0 })
  paidCount: number;

  @Prop({ default: 0 })
  totalCollected: number;

  /** FIN-04: số em được miễn. */
  @Prop({ default: 0 })
  waivedCount: number;

  /** FIN-04: tổng admin đã giảm so với học phí sau học bổng (âm là đã tăng). Không gồm khoản được miễn. */
  @Prop({ default: 0 })
  adjustmentTotal: number;

  /** FIN-03: kỳ thu (giữ cả khi đã huỷ, để tra cứu). */
  @Prop()
  periodKey?: string;

  /**
   * FIN-03: bằng periodKey khi khoản thu còn hiệu lực; bị $unset khi huỷ. Unique theo
   * (classId, activePeriodKey) nên một lớp không có 2 khoản thu hiệu lực cùng kỳ.
   * Dùng trường phụ thay vì partial index theo status ($in cần MongoDB ≥ 6.0).
   */
  @Prop()
  activePeriodKey?: string;

  /** FIN-03: header Idempotency-Key (tuỳ chọn) của request tạo. */
  @Prop()
  idempotencyKey?: string;

  /**
   * FIN-13: tạo ra ở trạng thái chờ duyệt và chưa từng được duyệt. Giữ cả khi bị từ chối hoặc
   * huỷ, để học sinh và phụ huynh không bao giờ thấy khoản này. Bỏ khi duyệt.
   */
  @Prop()
  neverApproved?: boolean;

  // FIN-01: ai huỷ, lúc nào, lý do
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  cancelledBy?: Types.ObjectId;

  @Prop()
  cancelledAt?: Date;

  @Prop()
  cancelReason?: string;

  @Prop({
    type: {
      listedRevenue: Number,
      scholarshipDiscountTotal: Number,
      scholarshipDiscountRatio: Number,
      expectedCollectionRate: Number,
      estimatedRevenue: Number,
      estimatedCost: Number,
      minProfitTarget: Number,
      projectedProfit: Number,
      discountCapAmount: Number,
      discountCapPercent: Number,
      collectedRevenue: Number,
      outstandingAmount: Number,
      overdueDebtAmount: Number,
      actualCollectionRate: Number,
      actualProfit: Number,
      riskLevel: String,
      isCapExceeded: Boolean,
      capExceedPolicy: String,
      capExceedReason: String,
      exceptionApprovedBy: { type: MongooseSchema.Types.ObjectId, ref: 'User' },
      exceptionApprovedAt: Date,
      exceptionRejectedBy: { type: MongooseSchema.Types.ObjectId, ref: 'User' },
      exceptionRejectedAt: Date,
      exceptionRejectedReason: String,
      snapshotAt: Date,
    },
    default: null,
  })
  financialSnapshot?: {
    listedRevenue: number;
    scholarshipDiscountTotal: number;
    scholarshipDiscountRatio: number;
    expectedCollectionRate: number;
    estimatedRevenue: number;
    estimatedCost: number;
    minProfitTarget: number;
    projectedProfit: number;
    discountCapAmount: number;
    discountCapPercent: number;
    collectedRevenue: number;
    outstandingAmount: number;
    overdueDebtAmount: number;
    actualCollectionRate: number;
    actualProfit: number;
    riskLevel: FinancialRiskLevel;
    isCapExceeded: boolean;
    capExceedPolicy: 'block' | 'request_exception';
    capExceedReason?: string;
    exceptionApprovedBy?: Types.ObjectId;
    exceptionApprovedAt?: Date;
    exceptionRejectedBy?: Types.ObjectId;
    exceptionRejectedAt?: Date;
    exceptionRejectedReason?: string;
    snapshotAt: Date;
  };
}

export const ClassPaymentRequestSchema =
  SchemaFactory.createForClass(ClassPaymentRequest);
ClassPaymentRequestSchema.index({ classId: 1, createdAt: -1 });

/**
 * FIN-03: một lớp chỉ có một khoản thu hiệu lực cho mỗi kỳ. Partial theo $exists + $type
 * (chạy trên mọi phiên bản MongoDB), bản ghi cũ chưa có activePeriodKey không bị ràng buộc.
 */
export const CLASS_PAYMENT_PERIOD_INDEX_NAME = 'uniq_class_active_period';
ClassPaymentRequestSchema.index(
  { classId: 1, activePeriodKey: 1 },
  {
    name: CLASS_PAYMENT_PERIOD_INDEX_NAME,
    unique: true,
    partialFilterExpression: {
      activePeriodKey: { $exists: true, $type: 'string' },
    },
  },
);
/** FIN-03: tra Idempotency-Key. */
ClassPaymentRequestSchema.index(
  { idempotencyKey: 1, createdBy: 1 },
  {
    name: 'class_payment_idempotency',
    partialFilterExpression: { idempotencyKey: { $exists: true } },
  },
);
