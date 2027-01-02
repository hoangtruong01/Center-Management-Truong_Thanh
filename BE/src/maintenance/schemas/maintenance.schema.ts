import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type MaintenanceDocument = HydratedDocument<Maintenance>;

/** Một lần bảo trì. Giữ cả tên để tài khoản bị xoá sau này vẫn biết ai đã bật, tắt. */
@Schema()
export class MaintenanceRun {
  _id: Types.ObjectId;

  @Prop({ type: Date, required: true })
  startedAt: Date;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  startedById: Types.ObjectId;

  @Prop({ type: String })
  startedByName: string;

  /** null: đang bảo trì. */
  @Prop({ type: Date, default: null })
  endedAt: Date | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  endedById?: Types.ObjectId;

  @Prop({ type: String })
  endedByName?: string;
}

/**
 * PLT-20: trạng thái bảo trì, chỉ một bản ghi `_id: 'current'`. Các lần bảo trì nằm chung bản ghi
 * này nên bật, tắt là một lệnh ghi duy nhất: không thể có hai lần cùng lúc, không cần index.
 */
@Schema({ collection: 'maintenance', versionKey: false })
export class Maintenance {
  @Prop({ type: String, required: true })
  _id: string;

  @Prop({ type: String, default: null })
  message: string | null;

  /** Chỉ để hiển thị, không tự tắt. */
  @Prop({ type: Date, default: null })
  expectedEndAt: Date | null;

  /** Cũ trước. */
  @Prop({ type: [SchemaFactory.createForClass(MaintenanceRun)] })
  runs: MaintenanceRun[];
}

export const MaintenanceSchema = SchemaFactory.createForClass(Maintenance);
