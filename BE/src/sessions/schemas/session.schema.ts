import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import {
  HydratedDocument,
  Query,
  Schema as MongooseSchema,
  Types,
  UpdateQuery,
} from 'mongoose';
import { SessionStatus, SessionType } from '../dto/create-session.dto';
import { vnDateKey, vnTimeKey } from '../../utils/vn-time';

export type SessionDocument = HydratedDocument<Session>;

@Schema({ timestamps: true })
export class Session {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'ClassEntity',
    required: false,
  })
  classId?: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: false })
  teacherId?: Types.ObjectId;

  @Prop()
  subject?: string;

  @Prop()
  title?: string;

  @Prop()
  room?: string;

  @Prop({ required: true })
  startTime: Date;

  @Prop({ required: true })
  endTime: Date;

  @Prop({ type: String, enum: SessionType, default: SessionType.Regular })
  type: SessionType;

  @Prop({ type: String, enum: SessionStatus, default: SessionStatus.Pending })
  status: SessionStatus;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Session' })
  originalSessionId?: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  cancelledBy?: Types.ObjectId;

  @Prop()
  cancelledAt?: Date;

  @Prop()
  cancelReason?: string;

  @Prop({ default: false })
  conflictResolutionRequired?: boolean;

  @Prop({
    type: String,
    enum: ['pending', 'resolved'],
    default: 'resolved',
  })
  conflictResolutionStatus?: 'pending' | 'resolved';

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  createdBy?: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  approvedBy?: Types.ObjectId;

  @Prop()
  approvedAt?: Date;

  @Prop()
  note?: string;

  // ===== Khoá chống trùng (tự tính, không nhận từ client) =====

  /** false khi buổi bị huỷ. Chỉ buổi đang hoạt động mới chiếm khung giờ. */
  @Prop({ default: true })
  isActive?: boolean;

  /** Ngày bắt đầu theo giờ VN, "YYYY-MM-DD". */
  @Prop()
  dateKey?: string;

  /** Giờ bắt đầu theo giờ VN, "HH:mm". */
  @Prop()
  slotKey?: string;

  /** Điểm danh được gắn vào buổi này theo phỏng đoán, cần admin/giáo viên xem lại. */
  @Prop({ default: false })
  needsReview?: boolean;

  @Prop()
  reviewReason?: string;
}

export const SessionSchema = SchemaFactory.createForClass(Session);

/**
 * Mỗi lớp chỉ có 1 buổi THƯỜNG đang hoạt động cho mỗi (ngày, giờ bắt đầu) theo giờ VN.
 * Buổi bù/kiểm tra không bị ràng buộc ở đây (trùng giờ được kiểm ở luồng lịch học).
 * partialFilterExpression chỉ dùng toán tử bằng / $exists để chạy được trên mọi bản MongoDB.
 *
 * Production tắt autoIndex: index này được tạo bằng `npm run db:indexes`
 * SAU KHI đã chạy script gộp dữ liệu trùng (xem src/scripts/attendance-dedupe.ts).
 */
export const SESSION_SLOT_INDEX_NAME = 'uniq_active_regular_session_slot';
SessionSchema.index(
  { classId: 1, dateKey: 1, slotKey: 1 },
  {
    unique: true,
    name: SESSION_SLOT_INDEX_NAME,
    partialFilterExpression: {
      isActive: true,
      type: SessionType.Regular,
      classId: { $exists: true },
      dateKey: { $exists: true },
      slotKey: { $exists: true },
    },
  },
);
SessionSchema.index({ classId: 1, startTime: 1 });

type SessionFields = Record<string, unknown>;

/** Tính dateKey/slotKey/isActive cho một object chứa startTime/status. */
export function deriveSessionKeys(fields: SessionFields): SessionFields {
  const derived: SessionFields = {};
  const startTime = fields.startTime as Date | string | undefined;
  if (startTime) {
    const d = new Date(startTime);
    if (!Number.isNaN(d.getTime())) {
      derived.dateKey = vnDateKey(d);
      derived.slotKey = vnTimeKey(d);
    }
  }
  if (fields.status !== undefined) {
    derived.isActive = fields.status !== SessionStatus.Cancelled;
  }
  return derived;
}

SessionSchema.pre('save', function () {
  Object.assign(
    this,
    deriveSessionKeys({ startTime: this.startTime, status: this.status }),
  );
});

SessionSchema.pre('insertMany', function (next, docs: unknown) {
  const list = (Array.isArray(docs) ? docs : [docs]) as SessionFields[];
  for (const doc of list) {
    if (doc && typeof doc === 'object') {
      Object.assign(doc, deriveSessionKeys(doc));
    }
  }
  next();
});

SessionSchema.pre(
  ['findOneAndUpdate', 'updateOne', 'updateMany'],
  function (this: Query<unknown, unknown>) {
    const update = this.getUpdate();
    if (!update || Array.isArray(update)) return;
    const u = update as UpdateQuery<SessionFields> & SessionFields;
    const query = (this.getQuery() || {}) as SessionFields;

    // Mongoose coi field không có toán tử ở cấp ngoài là $set.
    const setFields: SessionFields = { ...(u.$set as SessionFields) };
    for (const key of ['startTime', 'status']) {
      if (u[key] !== undefined && setFields[key] === undefined) {
        setFields[key] = u[key];
      }
    }
    const setDerived = deriveSessionKeys(setFields);

    const insertFields = (u.$setOnInsert || {}) as SessionFields;
    const insertDerived = deriveSessionKeys(insertFields);

    // Không ghi đè field đã nằm trong filter (upsert tự chép sang) hoặc đã có sẵn.
    const strip = (obj: SessionFields, ...taken: SessionFields[]) => {
      for (const key of Object.keys(obj)) {
        if (taken.some((t) => t && t[key] !== undefined)) delete obj[key];
      }
      return obj;
    };
    strip(setDerived, setFields);
    strip(insertDerived, query, insertFields, setFields, setDerived);

    const next: UpdateQuery<SessionFields> = { ...u };
    if (Object.keys(setDerived).length > 0) {
      next.$set = { ...(u.$set as SessionFields), ...setDerived };
    }
    if (Object.keys(insertDerived).length > 0) {
      next.$setOnInsert = { ...insertFields, ...insertDerived };
    }
    this.setUpdate(next);
  },
);
