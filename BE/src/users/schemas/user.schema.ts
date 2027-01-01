import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import type { LeaveReason } from '../../classes/schemas/enrollment-history.schema';
import { UserRole } from '../../common/enums/role.enum';
import { UserStatus } from '../../common/enums/user-status.enum';

export type UserDocument = HydratedDocument<User>;

export enum Gender {
  Male = 'male',
  Female = 'female',
  Other = 'other',
}

// Loại học bổng
export enum ScholarshipType {
  TeacherChild = 'teacher_child', // Con giáo viên
  PoorFamily = 'poor_family', // Hộ nghèo
  Orphan = 'orphan', // Con mồ côi
}

// ACC-06: trạng thái học tập của học sinh, tách biệt với `status` của tài khoản.
export const LEARNING_STATUSES = [
  'active',
  'paused',
  'left',
  'graduated',
] as const;
export type LearningStatus = (typeof LEARNING_STATUSES)[number];

/** Một lần đổi trạng thái học tập. */
export interface LearningStatusEntry {
  status: LearningStatus;
  /** Ngày áp dụng. */
  at: Date;
  expectedReturnAt?: Date;
  /** Như lý do rời lớp. */
  reason?: LeaveReason;
  note?: string;
  by?: Types.ObjectId;
  /** Lúc ghi, để xếp các dòng cùng `at`. */
  recordedAt: Date;
}

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email: string;

  @Prop({ unique: true, sparse: true, trim: true })
  phone?: string;

  @Prop({ required: false, index: true })
  branchId?: string;

  @Prop({ required: true })
  passwordHash: string;

  @Prop({
    type: String,
    enum: UserRole,
    default: UserRole.Student,
  })
  role: UserRole;

  @Prop()
  avatarUrl?: string;

  @Prop()
  dateOfBirth?: Date;

  @Prop({
    type: String,
    enum: Gender,
  })
  gender?: Gender;

  @Prop({
    type: String,
    enum: UserStatus,
    default: UserStatus.Active,
  })
  status: UserStatus;

  @Prop({ default: false })
  mustChangePassword: boolean;

  /**
   * SEC-03 (3.2): tăng khi đổi mật khẩu / admin reset / khoá / đăng xuất mọi thiết bị.
   * Token mang tv khác giá trị này bị từ chối (401 AUTH_SESSION_REVOKED).
   * Bản ghi cũ không có trường = 0, token cũ không có tv = 0 → vẫn dùng được.
   */
  @Prop({ default: 0 })
  tokenVersion: number;

  // ===== Mã số theo role =====
  // Mã số học sinh: HS0001, HS0002, ...
  @Prop({ unique: true, sparse: true })
  studentCode?: string;

  // Mã số giáo viên: GV0001, GV0002, ...
  @Prop({ unique: true, sparse: true })
  teacherCode?: string;

  // Mã số phụ huynh: PH + mã học sinh con (VD: PH0001)
  @Prop({ unique: true, sparse: true })
  parentCode?: string;

  // Email của học sinh con (dành cho phụ huynh)
  @Prop()
  childEmail?: string;

  // Danh sách ID các học sinh con (dành cho phụ huynh)
  @Prop({ type: [String], default: [] })
  childrenIds?: string[];

  // ===== Thông tin phụ huynh (của học sinh) =====
  @Prop()
  parentName?: string;

  @Prop()
  parentPhone?: string;

  // ===== Thông tin dành cho Giáo viên =====
  // Danh sách môn học giáo viên có thể dạy
  @Prop({ type: [String], default: [] })
  subjects: string[];

  // Mô tả/ghi chú về giáo viên (kinh nghiệm, chuyên môn...)
  @Prop()
  teacherNote?: string;

  // Trình độ học vấn
  @Prop()
  qualification?: string;

  // ===== Thông tin học bổng (dành cho học sinh) =====
  // Có học bổng hay không
  @Prop({ default: false })
  hasScholarship: boolean;

  // Loại học bổng
  @Prop({
    type: String,
    enum: ScholarshipType,
  })
  scholarshipType?: ScholarshipType;

  // Phần trăm học bổng (0-100)
  @Prop({ min: 0, max: 100 })
  scholarshipPercent?: number;

  /** Lần admin cấp mật khẩu tạm gần nhất, để báo cho admin khác cấp ngay sau đó. */
  @Prop({ type: Date, select: false })
  passwordResetAt?: Date;

  @Prop({ type: String, select: false })
  passwordResetBy?: string;

  // ===== Trạng thái học tập (ACC-06) =====
  /** Thiếu thì coi là `active`. Chỉ đổi qua PATCH /users/:id/learning-status hoặc khi vào lớp. */
  @Prop({ type: String, enum: LEARNING_STATUSES })
  learningStatus?: LearningStatus;

  @Prop({ type: Date })
  learningStatusAt?: Date;

  /** Ngày dự kiến học lại, chỉ có khi bảo lưu. */
  @Prop({ type: Date })
  expectedReturnAt?: Date;

  /** Cũ trước. Có lý do và ghi chú nội bộ nên mặc định không đọc ra. */
  @Prop({
    type: [
      {
        _id: false,
        status: String,
        at: Date,
        expectedReturnAt: Date,
        reason: String,
        note: String,
        by: MongooseSchema.Types.ObjectId,
        recordedAt: Date,
      },
    ],
    default: undefined,
    select: false,
  })
  learningStatusHistory?: LearningStatusEntry[];

  // ===== Lưu trữ (DAT-03) =====
  /** Không có hoặc null = đang hoạt động. */
  @Prop({ type: Date })
  archivedAt?: Date | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  archivedBy?: Types.ObjectId;

  @Prop({ type: String })
  archiveReason?: string | null;

  /** Các lần lưu trữ đã khôi phục: buổi học trong các khoảng này không tính vắng. */
  @Prop({
    type: [{ _id: false, from: Date, to: Date }],
    default: undefined,
    select: false,
  })
  archivedPeriods?: Array<{ from: Date; to: Date }>;

  /** Trạng thái trước khi lưu trữ, để khôi phục lại đúng. */
  @Prop({ type: String, select: false })
  statusBeforeArchive?: string;
}

export const UserSchema = SchemaFactory.createForClass(User);

// Danh sách tài khoản theo vai trò và cơ sở (CLS-08).
UserSchema.index({ role: 1, branchId: 1 });

// Tìm phụ huynh của học sinh (ACC-01).
UserSchema.index(
  { childrenIds: 1 },
  { partialFilterExpression: { role: UserRole.Parent } },
);
UserSchema.index(
  { childEmail: 1 },
  { partialFilterExpression: { role: UserRole.Parent } },
);

// Danh sách đã lưu trữ.
UserSchema.index(
  { archivedAt: 1 },
  { partialFilterExpression: { archivedAt: { $type: 'date' } } },
);
