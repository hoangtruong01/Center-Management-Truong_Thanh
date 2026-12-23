import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Assignment, AssignmentDocument } from './schemas/assignment.schema';
import { CreateAssignmentDto } from './dto/create-assignment.dto';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';
import { AssignmentNotificationsService } from './assignment-notifications.service';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  isObjectIdString,
  toIdString,
} from '../common/authz';

/**
 * Quyền với bài tập (SEC-04):
 * - Xem (theo lớp hoặc theo id): người thuộc lớp, tức admin, giáo viên của lớp,
 *   học sinh trong lớp, phụ huynh có con trong lớp.
 * - Tạo/sửa/xoá: admin, hoặc giáo viên của lớp.
 * Không có quyền hoặc id sai => 404.
 */
@Injectable()
export class AssignmentsService {
  constructor(
    @InjectModel(Assignment.name)
    private readonly assignmentModel: Model<AssignmentDocument>,
    private readonly authz: AccessPolicyService,
    private readonly assignmentNotifications: AssignmentNotificationsService,
  ) {}

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  private async loadClassIdOf(id: string): Promise<string> {
    if (!isObjectIdString(id)) this.notFound();
    const row = await this.assignmentModel
      .findById(id, { classId: 1 })
      .lean<{ classId?: unknown }>()
      .exec();
    if (!row) this.notFound();
    return toIdString(row.classId) ?? '';
  }

  /** Admin luôn qua (kể cả bài tập của lớp đã xoá); giáo viên phải dạy lớp. */
  private async assertCanManage(actor: Actor, classId: string): Promise<void> {
    if (this.authz.isAdmin(actor)) return;
    await this.authz.assertCanTeachClass(actor, classId);
  }

  /**
   * Tạo bài tập/bài kiểm tra mới
   */
  async create(actor: Actor, dto: CreateAssignmentDto) {
    await this.authz.assertCanTeachClass(actor, dto.classId);
    const assignment = new this.assignmentModel({
      ...dto,
      classId: new Types.ObjectId(dto.classId),
      subjectId: dto.subjectId ? new Types.ObjectId(dto.subjectId) : undefined,
      dueDate: new Date(dto.dueDate),
      createdBy: new Types.ObjectId(actor.id),
    });

    await assignment.save();
    // Báo HS trong lớp và PH; lỗi chỉ ghi log (xem AssignmentNotificationsService)
    await this.assignmentNotifications.notifyNewAssignment(assignment);

    return this.assignmentModel
      .findById(assignment._id)
      .populate('classId', 'name')
      .populate('subjectId', 'name')
      .populate('createdBy', 'name email')
      .exec();
  }

  /**
   * Lấy danh sách bài tập theo giáo viên
   */
  async findByTeacher(teacherId: string) {
    return this.assignmentModel
      .find({ createdBy: new Types.ObjectId(teacherId) })
      .populate('classId', 'name')
      .populate('subjectId', 'name')
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 })
      .exec();
  }

  /**
   * Lấy danh sách bài tập theo lớp (chỉ người thuộc lớp)
   */
  async findByClass(actor: Actor, classId: string) {
    await this.authz.assertClassMember(actor, classId);
    return this.assignmentModel
      .find({ classId: new Types.ObjectId(classId) })
      .populate('classId', 'name')
      .populate('subjectId', 'name')
      .populate('createdBy', 'name email')
      .sort({ dueDate: -1 })
      .exec();
  }

  /**
   * Lấy bài tập theo ID (chỉ người thuộc lớp của bài tập)
   */
  async findOne(actor: Actor, id: string) {
    const classId = await this.loadClassIdOf(id);
    if (!this.authz.isAdmin(actor)) {
      await this.authz.assertClassMember(actor, classId);
    }
    const assignment = await this.assignmentModel
      .findById(id)
      .populate('classId', 'name')
      .populate('subjectId', 'name')
      .populate('createdBy', 'name email')
      .exec();

    if (!assignment) this.notFound();

    return assignment;
  }

  /**
   * Cập nhật bài tập. Chuyển sang lớp khác thì cũng phải có quyền với lớp mới.
   */
  async update(actor: Actor, id: string, dto: UpdateAssignmentDto) {
    await this.assertCanManage(actor, await this.loadClassIdOf(id));
    if (dto.classId) {
      await this.authz.assertCanTeachClass(actor, dto.classId);
    }

    const updateData: any = { ...dto };

    if (dto.classId) {
      updateData.classId = new Types.ObjectId(dto.classId);
    }
    if (dto.subjectId) {
      updateData.subjectId = new Types.ObjectId(dto.subjectId);
    }
    if (dto.dueDate) {
      updateData.dueDate = new Date(dto.dueDate);
    }

    const updated = await this.assignmentModel
      .findByIdAndUpdate(id, updateData, { new: true })
      .populate('classId', 'name')
      .populate('subjectId', 'name')
      .populate('createdBy', 'name email')
      .exec();

    if (!updated) this.notFound();

    return updated;
  }

  /**
   * Xóa bài tập
   */
  async remove(actor: Actor, id: string) {
    await this.assertCanManage(actor, await this.loadClassIdOf(id));
    const deleted = await this.assignmentModel.findByIdAndDelete(id).exec();

    if (!deleted) this.notFound();

    return { message: 'Đã xoá bài tập', id };
  }
}
