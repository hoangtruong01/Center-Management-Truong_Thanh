import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { ScholarshipType as LegacyType } from '../../users/schemas/user.schema';
import { SCHOLARSHIP_MODES, type ScholarshipMode } from '../scholarship-rules';

export type ScholarshipSettingsDocument = HydratedDocument<ScholarshipSettings>;
export type CapExceedPolicy = 'block' | 'request_exception';

@Schema()
export class ScholarshipTypeEntry {
  _id: Types.ObjectId;

  @Prop({ type: String, required: true })
  name: string;

  @Prop({ type: String, enum: SCHOLARSHIP_MODES, required: true })
  defaultMode: ScholarshipMode;

  @Prop({ type: Number, required: true })
  defaultValue: number;

  @Prop({ type: Boolean, default: true })
  active: boolean;

  /** Giá trị `scholarshipType` cũ trên hồ sơ, chỉ có ở ba loại dựng sẵn. */
  @Prop({ type: String })
  legacyCode?: string;
}

/**
 * FIN-13: cấu hình học bổng, chỉ một bản ghi `_id: 'default'`. Các loại nằm chung bản ghi này để
 * tên loại không trùng được mà không cần index: mỗi lần ghi phải khớp `rev` đã đọc.
 */
@Schema({ collection: 'scholarship_settings', versionKey: false })
export class ScholarshipSettings {
  @Prop({ type: String, required: true })
  _id: string;

  @Prop({ type: Number, required: true, default: 0 })
  rev: number;

  @Prop({ type: Number, required: true })
  scholarshipCapPercent: number;

  @Prop({ type: String, required: true })
  capExceedPolicy: CapExceedPolicy;

  @Prop({ type: [SchemaFactory.createForClass(ScholarshipTypeEntry)] })
  types: ScholarshipTypeEntry[];
}

export const ScholarshipSettingsSchema =
  SchemaFactory.createForClass(ScholarshipSettings);

const builtIn = (
  id: string,
  name: string,
  defaultValue: number,
  legacyCode: LegacyType,
): ScholarshipTypeEntry => ({
  _id: new Types.ObjectId(id),
  name,
  defaultMode: 'percent',
  defaultValue,
  active: true,
  legacyCode,
});

/** Dùng khi chưa ai lưu cấu hình. `_id` cố định để học bổng cấp trước lần lưu đầu vẫn đúng loại. */
export const defaultScholarshipSettings = (): ScholarshipSettings => ({
  _id: 'default',
  rev: 0,
  scholarshipCapPercent: 40,
  capExceedPolicy: 'request_exception',
  types: [
    builtIn(
      '5c0000000000000000000001',
      'Con giáo viên',
      50,
      LegacyType.TeacherChild,
    ),
    builtIn('5c0000000000000000000002', 'Hộ nghèo', 70, LegacyType.PoorFamily),
    builtIn('5c0000000000000000000003', 'Con mồ côi', 100, LegacyType.Orphan),
  ],
});
