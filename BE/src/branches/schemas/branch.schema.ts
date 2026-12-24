import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type BranchDocument = HydratedDocument<Branch>;

/**
 * Trạng thái cơ sở. `status` là trường gốc; `isActive` luôn = (status === 'active'),
 * BranchesService ghi đồng bộ cả hai (app mobile cũ chỉ đọc/ghi isActive).
 */
export const BRANCH_STATUSES = ['active', 'inactive'] as const;
export type BranchStatus = (typeof BRANCH_STATUSES)[number];

@Schema({ timestamps: true })
export class Branch {
  @Prop({ required: true, unique: true, trim: true })
  name: string;

  @Prop({ required: false, trim: true })
  address?: string;

  @Prop({ required: false, trim: true })
  phone?: string;

  @Prop({ required: false, trim: true })
  description?: string;

  @Prop({ default: 'active', enum: [...BRANCH_STATUSES], type: String })
  status: BranchStatus;

  @Prop({ default: true, type: Boolean })
  isActive: boolean;
}

export const BranchSchema = SchemaFactory.createForClass(Branch);
