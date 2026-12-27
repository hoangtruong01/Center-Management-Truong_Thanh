import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Invoice, InvoiceDocument } from './schemas/invoice.schema';
import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { UpdateInvoiceDto } from './dto/update-invoice.dto';
import { UserDocument } from '../users/schemas/user.schema';
import { UserRole } from '../common/enums/role.enum';
import { User, UserDocument as UserDoc } from '../users/schemas/user.schema';
import { AccessPolicyService, idVariantsOf, toActor } from '../common/authz';

@Injectable()
export class TuitionService {
  constructor(
    @InjectModel(Invoice.name)
    private readonly model: Model<InvoiceDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDoc>,
    private readonly authz: AccessPolicyService,
  ) {}

  async create(dto: CreateInvoiceDto) {
    const doc = new this.model({
      ...dto,
      studentId: new Types.ObjectId(dto.studentId),
    });
    return doc.save();
  }

  listForUser(user: UserDocument) {
    if (user.role === UserRole.Admin) return this.model.find().exec();
    return this.model.find({ studentId: user._id }).exec();
  }

  // Lấy học phí của học sinh theo ID.
  // Invoice không có classId: populate('classId') làm Mongoose ném StrictPopulateError (500).
  async getStudentTuition(studentId: string) {
    return this.model
      .find({ studentId: new Types.ObjectId(studentId) })
      .populate('studentId', 'name fullName email')
      .sort({ createdAt: -1 })
      .exec();
  }

  /**
   * Học phí của các con (phụ huynh). Con = childrenIds + học sinh có email = childEmail
   * (AccessPolicyService.getChildIds, chính sách SEC-04; childEmail so không phân biệt hoa thường).
   */
  async getChildrenTuition(parent: UserDocument) {
    const childIds = await this.authz.getChildIds(toActor(parent));
    if (childIds.size === 0) {
      return [];
    }

    return this.model
      .find({ studentId: { $in: idVariantsOf([...childIds]) } })
      .populate('studentId', 'name fullName email')
      .sort({ createdAt: -1 })
      .exec();
  }

  async update(id: string, dto: UpdateInvoiceDto) {
    const updated = await this.model
      .findByIdAndUpdate(id, dto, { new: true })
      .exec();
    if (!updated) throw new NotFoundException('Không tìm thấy hoá đơn');
    return updated;
  }
}
