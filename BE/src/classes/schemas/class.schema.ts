import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type ClassDocument = HydratedDocument<ClassEntity>;

/**
 * Nguồn của ngày vào lớp:
 * - exact: ghi đúng lúc thêm HS vào lớp (code từ đợt này trở đi).
 * - approval: lấy từ ngày duyệt chuyển lớp (approvedAt), cho dữ liệu cũ.
 * - createdAt: suy từ ngày tạo tài khoản HS, cho dữ liệu cũ không có nguồn nào tốt hơn.
 */
export const ENROLLMENT_SOURCE = {
  Exact: 'exact',
  Approval: 'approval',
  CreatedAt: 'createdAt',
} as const;
export type EnrollmentSource =
  (typeof ENROLLMENT_SOURCE)[keyof typeof ENROLLMENT_SOURCE];

/** FIN-05: học phí tháng đang học khi em vào lớp giữa tháng. Thiếu thì như `full`. */
export const MID_TERM_FEE_POLICIES = [
  'full',
  'by_remaining_sessions',
  'none',
] as const;
export type MidTermFeePolicy = (typeof MID_TERM_FEE_POLICIES)[number];

/** Ngày HS vào lớp. studentIds vẫn là nguồn sự thật về "ai đang trong lớp". */
@Schema({ _id: false })
export class ClassEnrollment {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  studentId: Types.ObjectId;

  @Prop({ required: true })
  enrolledAt: Date;

  @Prop({
    required: true,
    type: String,
    enum: Object.values(ENROLLMENT_SOURCE),
  })
  enrolledAtSource: EnrollmentSource;

  /** FIN-05: cách tính admin chọn riêng cho em lúc thêm. */
  @Prop({ type: String, enum: MID_TERM_FEE_POLICIES })
  feePolicy?: MidTermFeePolicy;

  /** FIN-05: chưa tạo xong khoản thu cho lần vào này. Bỏ khi xong. */
  @Prop()
  feePending?: boolean;
}

export const ClassEnrollmentSchema =
  SchemaFactory.createForClass(ClassEnrollment);

@Schema({ timestamps: true })
export class ClassEntity {
  @Prop({ required: true })
  name: string;

  @Prop()
  subject?: string;

  @Prop()
  grade?: string;

  @Prop()
  description?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  teacherId?: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Branch' })
  branchId?: Types.ObjectId;

  @Prop({ default: 30 })
  maxStudents?: number;

  @Prop({
    type: [
      {
        dayOfWeek: Number,
        startTime: String,
        endTime: String,
        room: String,
      },
    ],
  })
  schedule?: {
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    room?: string;
  }[];

  @Prop({ type: [{ type: MongooseSchema.Types.ObjectId, ref: 'User' }], default: [] })
  studentIds: Types.ObjectId[];

  /**
   * Ngày vào lớp của từng HS. Thiếu dòng (dữ liệu cũ) thì suy từ nguồn khác.
   * Không trả ra API (select: false); code cần thì đọc tường minh '+enrollments'.
   */
  @Prop({ type: [ClassEnrollmentSchema], default: [], select: false })
  enrollments: ClassEnrollment[];

  @Prop()
  startDate?: Date;

  @Prop()
  endDate?: Date;

  @Prop({ default: 'active' })
  status: 'active' | 'inactive' | 'completed';

  // ===== Payment Fields =====
  @Prop({ default: 0 })
  fee: number;

  @Prop({ default: 'VND' })
  currency: string;

  @Prop()
  feeNote?: string;

  /** FIN-05: chỉ admin thấy, nên mặc định không đọc ra. */
  @Prop({
    type: String,
    enum: MID_TERM_FEE_POLICIES,
    default: 'full',
    select: false,
  })
  midTermFeePolicy?: MidTermFeePolicy;

  // ===== Lưu trữ (DAT-03) =====
  /** Không có hoặc null = đang hoạt động. */
  @Prop({ type: Date })
  archivedAt?: Date | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  archivedBy?: Types.ObjectId;

  @Prop({ type: String })
  archiveReason?: string | null;

  /** Trạng thái trước khi lưu trữ, để khôi phục lại đúng. */
  @Prop({ type: String, select: false })
  statusBeforeArchive?: string;
}

export const ClassSchema = SchemaFactory.createForClass(ClassEntity);

// Lớp của một học sinh: kiểm trùng lịch, quyền xem (CLS-03).
ClassSchema.index({ studentIds: 1 });

// Danh sách lớp theo giáo viên, theo cơ sở (CLS-08).
ClassSchema.index({ teacherId: 1 });
ClassSchema.index({ branchId: 1, status: 1 });

// Danh sách đã lưu trữ.
ClassSchema.index(
  { archivedAt: 1 },
  { partialFilterExpression: { archivedAt: { $type: 'date' } } },
);
