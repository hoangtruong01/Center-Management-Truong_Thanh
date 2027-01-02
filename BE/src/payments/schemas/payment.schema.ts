import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type PaymentDocument = HydratedDocument<Payment>;

export enum PaymentMethod {
  PAYOS = 'PAYOS',
  CASH = 'CASH',
  SCHOLARSHIP = 'SCHOLARSHIP',
  FAKE = 'FAKE',
}

export enum PaymentStatus {
  INIT = 'init',
  PENDING = 'pending',
  SUCCESS = 'success',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
  PENDING_CASH = 'pending_cash',
}

/** kept = giữ tiền (tính doanh thu), refunded = đã hoàn (toàn bộ hoặc một phần). */
export type ReconciliationOutcome = 'kept' | 'refunded';

@Schema({ timestamps: true })
export class Payment {
  // Liên kết với StudentPaymentRequest (flow mới)
  @Prop({
    type: [{ type: Types.ObjectId, ref: 'StudentPaymentRequest' }],
    required: true,
  })
  requestIds: Types.ObjectId[];

  // Người thanh toán (có thể là student hoặc parent)
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  paidBy: Types.ObjectId;

  // Student được thanh toán cho (nếu parent trả cho con)
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  studentId: Types.ObjectId;

  @Prop({ required: true })
  amount: number;

  @Prop({ type: String, enum: PaymentMethod, required: true })
  method: PaymentMethod;

  @Prop({ type: String, enum: PaymentStatus, default: PaymentStatus.INIT })
  status: PaymentStatus;

  // ===== VNPay Fields =====
  @Prop({ unique: true, sparse: true })
  vnpTxnRef?: string;

  @Prop()
  vnpTransactionNo?: string;

  @Prop()
  vnpBankCode?: string;

  @Prop({ type: Object })
  vnpReturnData?: Record<string, any>;

  @Prop({ type: Object })
  vnpIpnData?: Record<string, any>;

  // ===== Cash Fields =====
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  confirmedBy?: Types.ObjectId;

  @Prop()
  confirmedAt?: Date;

  // ===== Common =====
  @Prop()
  paidAt?: Date;

  @Prop()
  failReason?: string;

  // ===== Finance - Branch Snapshot =====
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Branch' })
  branchId?: Types.ObjectId; // Snapshot của student.branchId khi tạo payment

  @Prop()
  branchName?: string; // Snapshot của branch.name khi tạo payment

  @Prop()
  subjectName?: string; // Snapshot môn học (nối chuỗi nếu nhiều môn)

  // Nơi chuyển hướng sau khi thanh toán PayOS (web hoặc app mobile)
  @Prop({ type: String, enum: ['web', 'mobile'], default: 'web' })
  returnPlatform?: 'web' | 'mobile';

  // Giờ server lúc giao dịch được ghi nhận SUCCESS (khác paidAt do PayOS gửi).
  // Dùng để xác định giao dịch "chính" khi một khoản phí bị trả trùng.
  @Prop()
  succeededAt?: Date;

  // ===== Đối soát (trả trùng, nhận tiền cho giao dịch đã huỷ) =====
  @Prop({ default: false })
  needsReconciliation?: boolean;

  @Prop()
  reconciliationNote?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  reconciliationResolvedBy?: Types.ObjectId;

  @Prop()
  reconciliationResolvedAt?: Date;

  /** Kết quả đối soát. Giao dịch xử lý trước 26/12/2026 không có trường này. */
  @Prop({ type: String, enum: ['kept', 'refunded'] })
  reconciliationOutcome?: ReconciliationOutcome;

  /** Số tiền đã hoàn cho phụ huynh. Doanh thu = amount - refundedAmount. */
  @Prop()
  refundedAmount?: number;

  /** Lúc ghi nhận đã hoàn tiền. Lần hoàn trước khi có biên lai (FIN-07) không có trường này. */
  @Prop()
  refundedAt?: Date;

  // ===== Biên lai (FIN-07) =====
  /** BL-<năm>-<6 số>, cấp một lần khi nhận tiền. Giao dịch cũ không có. */
  @Prop({ unique: true, sparse: true })
  receiptNo?: string;

  /** Đã nhận tiền mà chưa cấp số. Giao dịch trước khi có biên lai không có cờ này. */
  @Prop({ select: false })
  receiptDue?: boolean;

  /** Các khoản được trả, chụp lúc tạo giao dịch: khoản phí đổi sau này thì biên lai vẫn giữ nguyên. */
  @Prop({
    type: [{ _id: false, title: String, className: String, amount: Number }],
    select: false,
    default: undefined,
  })
  receiptItems?: Array<{ title: string; className?: string; amount: number }>;
}

export const PaymentSchema = SchemaFactory.createForClass(Payment);
// API luôn trả ba trường này, chưa có thì null. Không đặt default null: index receiptNo sẽ trùng.
PaymentSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.receiptNo ??= null as never;
    ret.refundedAmount ??= null as never;
    ret.refundedAt ??= null as never;
    delete ret.receiptDue;
    delete ret.receiptItems;
    return ret;
  },
});
PaymentSchema.index({ studentId: 1, createdAt: -1 });
// vnpTxnRef đã có unique + sparse trong @Prop, không khai báo index lần 2
PaymentSchema.index({ requestIds: 1, status: 1 });
PaymentSchema.index(
  { needsReconciliation: 1, updatedAt: -1 },
  { partialFilterExpression: { needsReconciliation: true } },
);
// FIN-07: chỉ gồm giao dịch còn thiếu số biên lai, bình thường là trống.
PaymentSchema.index(
  { receiptDue: 1 },
  { partialFilterExpression: { receiptDue: true } },
);
