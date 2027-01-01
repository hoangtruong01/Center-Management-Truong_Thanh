import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { AttendanceStatus } from '../dto/create-attendance.dto';
import { LeaveReason } from '../../leave-requests/schemas/leave-request.schema';

export type AttendanceDocument = HydratedDocument<Attendance>;

/**
 * Nguồn của bản ghi điểm danh:
 * - manual: giáo viên/admin điểm danh.
 * - auto: hệ thống tự đánh vắng khi buổi kết thúc mà chưa ai điểm danh.
 * Bản ghi cũ (trước khi có field này) không có source; script gộp trùng
 * nhận diện bằng markedBy + note + updatedAt (xem attendance-dedupe.ts).
 */
export enum AttendanceSource {
  Manual = 'manual',
  Auto = 'auto',
}

/** ATT-02: một lần đổi trạng thái. Lần điểm danh đầu không tính. */
export interface AttendanceChange {
  from: AttendanceStatus;
  to: AttendanceStatus;
  at: Date;
  /** null: hệ thống đổi theo đơn xin nghỉ. */
  by: Types.ObjectId | null;
  reason: string | null;
  source: 'manual' | 'leave';
}

@Schema({ timestamps: true })
export class Attendance {
  createdAt?: Date;
  updatedAt?: Date;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Session', required: true })
  sessionId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  studentId: Types.ObjectId;

  @Prop({ type: String, enum: AttendanceStatus, required: true })
  status: AttendanceStatus;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  markedBy?: Types.ObjectId;

  @Prop()
  note?: string;

  @Prop({ type: String, enum: AttendanceSource })
  source?: AttendanceSource;

  /**
   * Đơn xin nghỉ đã duyệt làm buổi này thành có phép, và lý do trong đơn (ATT-01). Không trả ra
   * mặc định: GV dạy thay chỉ được biết em có phép.
   */
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'LeaveRequest',
    select: false,
  })
  leaveRequestId?: Types.ObjectId;

  @Prop({ type: String, enum: LeaveReason, select: false })
  leaveReason?: LeaveReason;

  /**
   * ATT-02: lịch sử sửa, cũ trước. Nằm trong bản ghi để ghi cùng lúc với trạng thái, hai người sửa
   * một lúc không mất dòng nào. Có lý do nên mặc định không đọc ra, chỉ API của admin xin thêm.
   */
  @Prop({
    type: [
      {
        _id: false,
        from: String,
        to: String,
        at: Date,
        by: { type: MongooseSchema.Types.ObjectId, ref: 'User' },
        reason: String,
        source: String,
      },
    ],
    default: undefined,
    select: false,
  })
  history?: AttendanceChange[];
}

export const AttendanceSchema = SchemaFactory.createForClass(Attendance);

/** Mỗi học sinh chỉ có 1 bản ghi điểm danh trong 1 buổi. */
export const ATTENDANCE_UNIQUE_INDEX_NAME = 'uniq_session_student';
AttendanceSchema.index(
  { sessionId: 1, studentId: 1 },
  { unique: true, name: ATTENDANCE_UNIQUE_INDEX_NAME },
);
AttendanceSchema.index({ studentId: 1, createdAt: -1 });

/** Ghi chú của bản ghi tự đánh vắng (cũ và mới), dùng để nhận diện bản ghi cũ. */
export const AUTO_ABSENT_NOTES = [
  'Tu dong danh vang do giao vien chua diem danh truoc khi ket thuc buoi hoc',
  'Hệ thống tự động đánh vắng do giáo viên không điểm danh.',
];
