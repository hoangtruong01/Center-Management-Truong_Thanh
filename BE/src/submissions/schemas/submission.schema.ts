import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type SubmissionDocument = HydratedDocument<Submission>;

export enum SubmissionStatus {
  Submitted = 'submitted',
  Late = 'late',
}

@Schema({ timestamps: true })
export class Submission {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Assignment', required: true })
  assignmentId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  studentId: Types.ObjectId;

  @Prop({ required: true })
  submittedAt: Date;

  /**
   * File đầu tiên của bài nộp. Giữ để tương thích client cũ (web giáo viên đọc fileUrl).
   * Bài nộp mới: luôn bằng fileUrls[0] nếu có file; bài chỉ có chữ thì để trống.
   */
  @Prop()
  fileUrl?: string;

  /** Các file bài làm (tối đa SUBMISSION_MAX_FILES). Bài cũ không có field này. */
  @Prop({ type: [String], default: undefined })
  fileUrls?: string[];

  /** Nội dung chữ học sinh làm trực tiếp. */
  @Prop({ trim: true })
  content?: string;

  @Prop({ type: String, enum: SubmissionStatus, required: true })
  status: SubmissionStatus;

  @Prop({ default: false })
  graded: boolean;

  @Prop()
  grade?: number;

  @Prop()
  maxScore?: number;
}

export const SUBMISSION_MAX_FILES = 5;
export const SUBMISSION_CONTENT_MAX = 5000;

export const SubmissionSchema = SchemaFactory.createForClass(Submission);

/** Danh sách file của một bài nộp, kể cả bài cũ chỉ có fileUrl. */
export function submissionFiles(s: { fileUrl?: string | null; fileUrls?: string[] | null }): string[] {
  if (Array.isArray(s.fileUrls) && s.fileUrls.length > 0) return s.fileUrls;
  return s.fileUrl ? [s.fileUrl] : [];
}

// Response luôn có fileUrls (mảng) để client mới không phải xử lý bài cũ.
SubmissionSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.fileUrls = submissionFiles(ret);
    return ret;
  },
});

// Index để query nhanh
SubmissionSchema.index({ assignmentId: 1, studentId: 1 });
/**
 * DAT-05: mỗi HS 1 bài nộp cho một bài tập. Thứ tự khoá ngược với index trên để không đụng
 * index cũ (không unique) đã có trên database. Chạy `npm run submissions:dedupe` trước khi tạo.
 */
export const SUBMISSION_UNIQUE_INDEX_NAME = 'uniq_submission_student_assignment';
SubmissionSchema.index(
  { studentId: 1, assignmentId: 1 },
  { name: SUBMISSION_UNIQUE_INDEX_NAME, unique: true },
);
SubmissionSchema.index({ studentId: 1, submittedAt: -1 });
