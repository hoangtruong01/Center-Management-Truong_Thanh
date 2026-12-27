import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model } from 'mongoose';
import { Branch, BranchDocument } from './schemas/branch.schema';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { ListBranchesDto } from './dto/list-branches.dto';
import { paginate } from '../common/pagination/page-query';
import { searchIn } from '../common/pagination/search';
import { idVariants, isObjectIdString } from '../common/authz';
import { User } from '../users/schemas/user.schema';
import { ClassEntity } from '../classes/schemas/class.schema';
import { Payment } from '../payments/schemas/payment.schema';
import { Expense } from '../expenses/schemas/expense.schema';

export const BRANCH_IN_USE_MESSAGE =
  'Cơ sở còn lớp học hoặc tài khoản. Hãy chuyển sang Tạm ngưng thay vì xoá.';

@Injectable()
export class BranchesService {
  private readonly logger = new Logger(BranchesService.name);

  constructor(
    @InjectModel(Branch.name)
    private readonly branchModel: Model<BranchDocument>,
    @InjectConnection() private readonly connection: Connection,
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

  findPage(query: ListBranchesDto) {
    return paginate(
      this.branchModel.find(searchIn(query.q, ['name', 'address'])),
      query,
    );
  }

  async findOne(id: string) {
    if (!isObjectIdString(id))
      throw new NotFoundException('Không tìm thấy cơ sở');
    const branch = await this.branchModel.findById(id).exec();
    if (!branch) throw new NotFoundException('Không tìm thấy cơ sở');
    return branch;
  }

  async update(id: string, dto: UpdateBranchDto) {
    if (!isObjectIdString(id))
      throw new NotFoundException('Không tìm thấy cơ sở');
    const updated = await this.branchModel
      .findByIdAndUpdate(id, this.syncStatusFlags(dto, id), {
        new: true,
        runValidators: true,
      })
      .exec();
    if (!updated) throw new NotFoundException('Không tìm thấy cơ sở');
    return updated;
  }

  /**
   * Còn dữ liệu gắn với cơ sở (lớp, tài khoản, khoản thu, chi phí) thì không xoá: 409 BRANCH_IN_USE.
   * Xoá sẽ làm các bản ghi đó trỏ tới cơ sở không còn tồn tại; nên chuyển sang "Tạm ngưng".
   */
  async remove(id: string) {
    if (!isObjectIdString(id))
      throw new NotFoundException('Không tìm thấy cơ sở');
    const exists = await this.branchModel.exists({ _id: id });
    if (!exists) throw new NotFoundException('Không tìm thấy cơ sở');

    const inUse = await this.countBranchUsage(id);
    if (Object.values(inUse).some((n) => n > 0)) {
      throw new ConflictException({
        statusCode: 409,
        code: 'BRANCH_IN_USE',
        message: BRANCH_IN_USE_MESSAGE,
        inUse,
      });
    }
    await this.branchModel.deleteOne({ _id: id }).exec();
  }

  /** Đếm bản ghi còn trỏ tới cơ sở. branchId có thể lưu ObjectId hoặc chuỗi (users). */
  private async countBranchUsage(id: string) {
    const filter = { branchId: { $in: idVariants(id) } };
    const count = (modelName: string) =>
      this.connection.model(modelName).countDocuments(filter).exec();
    const [classes, users, payments, expenses] = await Promise.all([
      count(ClassEntity.name),
      count(User.name),
      count(Payment.name),
      count(Expense.name),
    ]);
    return { classes, users, payments, expenses };
  }
}
