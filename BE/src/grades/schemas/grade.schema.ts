import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type GradeDocument = HydratedDocument<Grade>;

export enum GradeType {
  Assignment = 'assignment',
  Manual = 'manual',
}

export enum GradeCategory {
  Test15Minutes = 'test_15p',      // Kiểm tra 15 phút
  Test30Minutes = 'test_30p',      // Kiểm tra 30 phút (1 tiết)
  MidTerm = 'giua_ky',             // Giữa kỳ
  FinalTerm = 'cuoi_ky',           // Cuối kỳ
  Other = 'khac',                  // Khác
}

@Schema({ timestamps: true })
export class Grade {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  studentId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ClassEntity', required: true })
  classId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Subject' })
  subjectId?: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Assignment' })
  assignmentId?: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'GradingSheet' })
  gradingSheetId?: Types.ObjectId;

  @Prop({ required: true })
  score: number;

  @Prop({ required: true })
  maxScore: number;

  @Prop({ type: String, enum: GradeType, default: GradeType.Assignment })
  type: GradeType;

  @Prop({ type: String, enum: GradeCategory })
  category?: GradeCategory;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  gradedBy: Types.ObjectId;

  @Prop({ required: true })
  gradedAt: Date;

  @Prop()
  feedback?: string;
}

export const GradeSchema = SchemaFactory.createForClass(Grade);

// Indexes
GradeSchema.index({ studentId: 1, assignmentId: 1 });
/**
 * DAT-05: mỗi HS 1 điểm cho một bài tập, 1 điểm cho một bảng điểm. Dữ liệu cũ phải chạy
 * `npm run grades:dedupe` trước khi tạo index. Điểm nhập tay lẻ (không có 2 id này) không bị giới hạn.
 */
export const GRADE_ASSIGNMENT_INDEX_NAME = 'uniq_grade_assignment_student';
export const GRADE_SHEET_INDEX_NAME = 'uniq_grade_sheet_student';
GradeSchema.index(
  { assignmentId: 1, studentId: 1 },
  {
    name: GRADE_ASSIGNMENT_INDEX_NAME,
    unique: true,
    partialFilterExpression: { assignmentId: { $type: 'objectId' } },
  },
);
GradeSchema.index(
  { gradingSheetId: 1, studentId: 1 },
  {
    name: GRADE_SHEET_INDEX_NAME,
    unique: true,
    partialFilterExpression: { gradingSheetId: { $type: 'objectId' } },
  },
);
GradeSchema.index({ assignmentId: 1 });
GradeSchema.index({ studentId: 1, gradedAt: -1 });
