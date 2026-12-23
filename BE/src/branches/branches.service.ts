import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Branch, BranchDocument } from './schemas/branch.schema';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { isObjectIdString } from '../common/authz';

@Injectable()
export class BranchesService {
  private readonly logger = new Logger(BranchesService.name);

  constructor(
    @InjectModel(Branch.name)
    private readonly branchModel: Model<BranchDocument>,
  ) {}

  /**
   * Ghi đồng bộ status (trường gốc) và isActive.
   * - Có status: isActive = (status === 'active'). Gửi kèm isActive mâu thuẫn thì status thắng, ghi log.
   * - Chỉ có isActive (app mobile cũ): status tính theo isActive.
   * - Không có cờ nào: giữ nguyên (tạo mới thì theo mặc định của schema).
   */
  private syncStatusFlags<T extends { status?: string; isActive?: boolean }>(
    dto: T,
    branchRef: string,
  ): Record<string, unknown> {
    const { status, isActive, ...rest } = dto;
    if (status !== undefined) {
      const derived = status === 'active';
      if (isActive !== undefined && isActive !== derived) {
        this.logger.warn(
          `Cơ sở ${branchRef}: status="${status}" và isActive=${isActive} mâu thuẫn, lấy theo status`,
        );
      }
      return { ...rest, status, isActive: derived };
    }
    if (isActive !== undefined) {
      return { ...rest, isActive, status: isActive ? 'active' : 'inactive' };
    }
    return rest;
  }

  create(dto: CreateBranchDto) {
    return this.branchModel.create(this.syncStatusFlags(dto, `mới "${dto.name}"`));
  }

  findAll() {
    return this.branchModel.find().exec();
  }

  async findOne(id: string) {
    if (!isObjectIdString(id)) throw new NotFoundException('Branch not found');
    const branch = await this.branchModel.findById(id).exec();
    if (!branch) throw new NotFoundException('Branch not found');
    return branch;
  }

  async update(id: string, dto: UpdateBranchDto) {
    if (!isObjectIdString(id)) throw new NotFoundException('Branch not found');
    const updated = await this.branchModel
      .findByIdAndUpdate(id, this.syncStatusFlags(dto, id), {
        new: true,
        runValidators: true,
      })
      .exec();
    if (!updated) throw new NotFoundException('Branch not found');
    return updated;
  }

  async remove(id: string) {
    const res = await this.branchModel.findByIdAndDelete(id).exec();
    if (!res) throw new NotFoundException('Branch not found');
  }
}
