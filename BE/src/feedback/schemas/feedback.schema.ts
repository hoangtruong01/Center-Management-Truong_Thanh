import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type FeedbackDocument = HydratedDocument<Feedback>;

// Tiêu chí đánh giá
export class EvaluationCriteria {
  @Prop({ required: true, min: 1, max: 5 })
  teachingQuality: number; // Chất lượng giảng dạy

  @Prop({ required: true, min: 1, max: 5 })
  communication: number; // Khả năng giao tiếp

  @Prop({ required: true, min: 1, max: 5 })
  punctuality: number; // Đúng giờ

  @Prop({ required: true, min: 1, max: 5 })
  materialPreparation: number; // Chuẩn bị bài giảng

  @Prop({ required: true, min: 1, max: 5 })
  studentInteraction: number; // Tương tác với học sinh
}

@Schema({ timestamps: true })
export class Feedback {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  teacherId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  studentId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ClassEntity' })
  classId?: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EvaluationPeriod' })
  evaluationPeriodId?: Types.ObjectId;

  // Điểm tổng hợp (trung bình của các tiêu chí)
  @Prop({ required: true, min: 1, max: 5 })
  rating: number;

  // Đánh giá chi tiết theo tiêu chí
  @Prop({ type: Object })
  criteria?: EvaluationCriteria;

  @Prop()
  comment?: string;

  @Prop({ default: true })
  anonymous: boolean;

  @Prop({ default: 'submitted', enum: ['draft', 'submitted'] })
  status: 'draft' | 'submitted';

  @Prop()
  submittedAt?: Date;
}

export const FeedbackSchema = SchemaFactory.createForClass(Feedback);

// G5b-6: mỗi HS chỉ có 1 đánh giá đã nộp cho 1 GV, 1 lớp, trong 1 đợt (chặn cả khi gửi đồng thời).
FeedbackSchema.index(
  { studentId: 1, teacherId: 1, classId: 1, evaluationPeriodId: 1 },
  {
    name: 'uniq_submitted_feedback',
    unique: true,
    partialFilterExpression: {
      status: 'submitted',
      classId: { $exists: true },
      evaluationPeriodId: { $exists: true },
    },
  },
);
FeedbackSchema.index({ teacherId: 1, status: 1 });
