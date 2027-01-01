import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { ENROLLMENT_SOURCE, type EnrollmentSource } from './class.schema';

export type EnrollmentHistoryDocument = HydratedDocument<EnrollmentHistory>;

export const LEAVE_REASONS = [
  'moved',
  'schedule',
  'fee',
  'dissatisfied',
  'other',
] as const;
export type LeaveReason = (typeof LEAVE_REASONS)[number];

/**
 * Một lần học đã kết thúc của học sinh ở một lớp. `classes.enrollments` chỉ giữ em đang học, nên
 * rời lớp thì ghi vào đây. `_id` suy từ lớp, em và ngày vào: gọi lại không tạo hai dòng.
 */
@Schema({ collection: 'enrollment_history', timestamps: true })
export class EnrollmentHistory {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'ClassEntity',
    required: true,
  })
  classId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  studentId: Types.ObjectId;

  @Prop({ required: true })
  className: string;

  @Prop()
  subject?: string;

  /** Dữ liệu cũ không ghi ngày vào thì null. */
  @Prop({ type: Date, default: null })
  joinedAt: Date | null;

  @Prop({ type: String, enum: Object.values(ENROLLMENT_SOURCE) })
  joinedAtSource?: EnrollmentSource;

  @Prop({ required: true })
  leftAt: Date;

  @Prop({ type: String, enum: LEAVE_REASONS, required: true })
  reason: LeaveReason;

  /** Ghi chú nội bộ của admin. */
  @Prop()
  note?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  by?: Types.ObjectId;

  /** Lần gọi đã ghi dòng này. */
  @Prop({ type: MongooseSchema.Types.ObjectId })
  operationId?: Types.ObjectId;

  /** Ghi trước khi gỡ em khỏi lớp, đặt true sau khi gỡ xong. false mà em còn trong lớp: chưa rời. */
  @Prop({ default: false })
  done: boolean;

  /** Lượt cho rời lớp đang chạy giữ dòng này tới lúc nào. */
  @Prop()
  busyUntil?: Date;
}

export const EnrollmentHistorySchema =
  SchemaFactory.createForClass(EnrollmentHistory);
EnrollmentHistorySchema.index({ studentId: 1, leftAt: -1 });
