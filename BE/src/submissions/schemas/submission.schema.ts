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

  @Prop({ required: true })
  fileUrl: string;

  @Prop({ type: String, enum: SubmissionStatus, required: true })
  status: SubmissionStatus;

  @Prop({ default: false })
  graded: boolean;

  @Prop()
  grade?: number;

  @Prop()
  maxScore?: number;
}

export const SubmissionSchema = SchemaFactory.createForClass(Submission);

// Index để query nhanh
SubmissionSchema.index({ assignmentId: 1, studentId: 1 });
SubmissionSchema.index({ studentId: 1, submittedAt: -1 });
