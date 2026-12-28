import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type LeaveRequestDocument = HydratedDocument<LeaveRequest>;

export enum LeaveStatus {
  Pending = 'pending',
  Approved = 'approved',
  Rejected = 'rejected',
  Cancelled = 'cancelled',
}

export enum LeaveReason {
  Sick = 'sick',
  Family = 'family',
  Other = 'other',
}

/** Một buổi trong đơn. Buổi chỉ có trong lịch tuần thì chưa có `sessionId`. */
@Schema({ _id: false })
export class LeaveLesson {
  @Prop({ required: true })
  startTime: Date;

  @Prop({ required: true })
  endTime: Date;

  /** Khoá của buổi, không đổi khi ô lịch tuần được tạo thành bản ghi buổi (xem leave-lessons.ts). */
  @Prop({ required: true })
  lessonKey: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, default: null })
  sessionId: Types.ObjectId | null;
}

const LeaveLessonSchema = SchemaFactory.createForClass(LeaveLesson);

/** Đơn xin nghỉ học của một học sinh ở một lớp, do phụ huynh gửi (ATT-01). */
@Schema({ timestamps: true })
export class LeaveRequest {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  studentId: Types.ObjectId;

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'ClassEntity',
    required: true,
  })
  classId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  senderId: Types.ObjectId;

  @Prop({ type: [LeaveLessonSchema], required: true })
  lessons: LeaveLesson[];

  @Prop({ type: String, enum: LeaveReason, required: true })
  reason: LeaveReason;

  @Prop()
  note?: string;

  @Prop({
    type: [{ type: MongooseSchema.Types.ObjectId, ref: 'LeaveImage' }],
    default: [],
  })
  imageIds: Types.ObjectId[];

  @Prop({ type: String, enum: LeaveStatus, default: LeaveStatus.Pending })
  status: LeaveStatus;

  /**
   * true khi đơn chờ hoặc đã duyệt; từ chối hoặc huỷ thì gỡ, cùng lượt ghi với `status`. Dùng cho
   * index chống trùng: điều kiện lọc của index không dùng được $in trên MongoDB trước 6.0.
   */
  @Prop({ type: Boolean })
  active?: boolean;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  reviewedBy?: Types.ObjectId;

  @Prop()
  reviewedAt?: Date;

  @Prop()
  rejectReason?: string;

  @Prop()
  cancelledAt?: Date;

  createdAt?: Date;
}

export const LeaveRequestSchema = SchemaFactory.createForClass(LeaveRequest);

/** Mỗi buổi của một học sinh chỉ nằm trong một đơn chờ hoặc đã duyệt. */
export const LEAVE_LESSON_INDEX_NAME = 'uniq_active_leave_per_lesson';
LeaveRequestSchema.index(
  { studentId: 1, 'lessons.lessonKey': 1 },
  {
    unique: true,
    name: LEAVE_LESSON_INDEX_NAME,
    partialFilterExpression: { active: true },
  },
);
LeaveRequestSchema.index({ studentId: 1, createdAt: -1 });
LeaveRequestSchema.index({ classId: 1, status: 1, createdAt: -1 });
LeaveRequestSchema.index({ status: 1, createdAt: -1 });
LeaveRequestSchema.index({ classId: 1, 'lessons.startTime': 1 });
LeaveRequestSchema.index({ imageIds: 1 });
