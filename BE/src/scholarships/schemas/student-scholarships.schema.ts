import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import {
  SCHOLARSHIP_MODES,
  type ScholarshipMode,
  type ScholarshipTerm,
} from '../scholarship-rules';

export type StudentScholarshipsDocument = HydratedDocument<StudentScholarships>;

export type ScholarshipAction =
  | 'grant'
  | 'update'
  | 'extend'
  | 'stop'
  | 'replace'
  | 'convert';

export interface ScholarshipChange {
  field: 'type' | 'mode' | 'value' | 'fromPeriod' | 'toPeriod';
  from: string | number | null;
  to: string | number | null;
}

export interface ScholarshipHistoryEntry {
  action: ScholarshipAction;
  at: Date;
  /** null: hệ thống. */
  by: Types.ObjectId | null;
  reason: string;
  changes: ScholarshipChange[];
}

@Schema()
export class ScholarshipItem implements ScholarshipTerm {
  _id: Types.ObjectId;

  /** null: dữ liệu cũ không ghi loại. */
  @Prop({ type: MongooseSchema.Types.ObjectId, default: null })
  typeId: Types.ObjectId | null;

  @Prop({ type: String, enum: SCHOLARSHIP_MODES, required: true })
  mode: ScholarshipMode;

  @Prop({ type: Number, required: true })
  value: number;

  @Prop({ type: String, default: null })
  fromPeriod: string | null;

  @Prop({ type: String, default: null })
  toPeriod: string | null;

  @Prop({ type: String, default: null })
  stoppedFrom?: string | null;

  @Prop({ type: Date, default: null })
  stoppedAt?: Date | null;

  @Prop({ type: String, default: null })
  stopReason?: string | null;

  /**
   * Lệnh dừng có chọn tính lại khoản chưa đóng mà chưa tính xong. Ghi cùng lúc với lệnh dừng, gỡ khi
   * tính xong; còn cờ này thì gửi lại lệnh dừng là tính tiếp.
   */
  @Prop({ type: Boolean })
  unpaidPending?: boolean;

  @Prop({ type: String, required: true })
  reason: string;

  @Prop({ type: Date, required: true })
  createdAt: Date;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null })
  createdBy: Types.ObjectId | null;

  @Prop({
    type: [
      {
        _id: false,
        action: String,
        at: Date,
        by: { type: MongooseSchema.Types.ObjectId, ref: 'User', default: null },
        reason: String,
        changes: [
          {
            _id: false,
            field: String,
            from: MongooseSchema.Types.Mixed,
            to: MongooseSchema.Types.Mixed,
          },
        ],
      },
    ],
  })
  history: ScholarshipHistoryEntry[];
}

/**
 * FIN-13: mọi học bổng của một học sinh nằm trong một bản ghi, `_id` là id học sinh. Ghi có điều
 * kiện theo `rev`, nên hai người cấp cùng lúc chỉ một người thành công và học bổng cũ, mới luôn
 * đổi cùng nhau, không cần index hay transaction.
 */
@Schema({ collection: 'student_scholarships', versionKey: false })
export class StudentScholarships {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  _id: Types.ObjectId;

  @Prop({ type: Number, required: true })
  rev: number;

  @Prop({ type: [SchemaFactory.createForClass(ScholarshipItem)] })
  items: ScholarshipItem[];
}

export const StudentScholarshipsSchema =
  SchemaFactory.createForClass(StudentScholarships);
