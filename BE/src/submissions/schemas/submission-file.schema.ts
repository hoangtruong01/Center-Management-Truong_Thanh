import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type SubmissionFileDocument = HydratedDocument<SubmissionFile>;

/**
 * File học sinh tải lên cho bài nộp. File nằm trong thư mục riêng (không công khai),
 * chỉ tải được qua GET /submissions/files/:id sau khi kiểm quyền.
 * submissionId trống = đã tải lên nhưng chưa nộp bài.
 */
@Schema({ timestamps: true })
export class SubmissionFile {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  ownerId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Assignment', required: true })
  assignmentId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Submission' })
  submissionId?: Types.ObjectId;

  /** Tên file trên đĩa, do máy chủ đặt (<id>.<đuôi>). Không trả về client. */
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

export const SubmissionFileSchema = SchemaFactory.createForClass(SubmissionFile);

SubmissionFileSchema.index({ ownerId: 1, assignmentId: 1, submissionId: 1 });

/** Đường dẫn nội bộ của file bài nộp, dùng trong fileUrls. */
export const SUBMISSION_FILE_REF = /^\/submissions\/files\/([a-f0-9]{24})$/i;

export function submissionFileRef(id: Types.ObjectId | string): string {
  return `/submissions/files/${id.toString()}`;
}
