import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { unlink } from 'fs/promises';
import { join } from 'path';
import { Assignment, AssignmentDocument } from './schemas/assignment.schema';
import { CreateAssignmentDto } from './dto/create-assignment.dto';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';
import { AssignmentNotificationsService } from './assignment-notifications.service';
import { ASSIGNMENT_ERROR, ASSIGNMENT_ERROR_MESSAGE } from './assignment-errors';
import { Submission, SubmissionDocument } from '../submissions/schemas/submission.schema';
import { Grade, GradeDocument } from '../grades/schemas/grade.schema';
import {
  SubmissionFile,
  SubmissionFileDocument,
} from '../submissions/schemas/submission-file.schema';
import { submissionFilesDir } from '../submissions/submission-files.service';
import { UserRole } from '../common/enums/role.enum';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  idVariantsOf,
  isObjectIdString,
  sameId,
  toIdString,
} from '../common/authz';

type AssignmentLite = {
  _id: Types.ObjectId;
  title: string;
  classId?: unknown;
  dueDate?: Date;
  maxScore?: number;
};

/** Số bài nộp của một bài tập trong GET /assignments. */
type SubmissionCounts = { submissionCount: number; ungradedCount: number };

const NO_SUBMISSIONS: SubmissionCounts = { submissionCount: 0, ungradedCount: 0 };

/**
 * Quyền với bài tập (SEC-04):
 * - Xem (theo lớp hoặc theo id): người thuộc lớp, tức admin, giáo viên của lớp,
 *   học sinh trong lớp, phụ huynh có con trong lớp.
 * - Tạo/sửa/xoá: admin, hoặc giáo viên đang dạy lớp (không cần là người tạo bài).
 * Không có quyền hoặc id sai => 404.
 *
 * Ràng buộc dữ liệu:
 * - Hạn nộp phải ở tương lai khi tạo, và khi sửa có đổi hạn nộp (400 ASSIGNMENT_DUE_IN_PAST).
 * - Đã có bài nộp: không đổi lớp, không xoá (409 ASSIGNMENT_HAS_SUBMISSIONS).
 * - Đã có điểm: không đổi điểm tối đa (409 ASSIGNMENT_HAS_GRADES).
 */
@Injectable()
export class AssignmentsService {
  constructor(
    @InjectModel(Assignment.name)
    private readonly assignmentModel: Model<AssignmentDocument>,
    @InjectModel(Submission.name)
    private readonly submissionModel: Model<SubmissionDocument>,
    @InjectModel(Grade.name)
    private readonly gradeModel: Model<GradeDocument>,
    @InjectModel(SubmissionFile.name)
    private readonly submissionFileModel: Model<SubmissionFileDocument>,
    private readonly authz: AccessPolicyService,
    private readonly assignmentNotifications: AssignmentNotificationsService,
  ) {}

  private readonly logger = new Logger(AssignmentsService.name);

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  private async loadLite(id: string): Promise<AssignmentLite> {
    if (!isObjectIdString(id)) this.notFound();
    const row = await this.assignmentModel
      .findById(id, { title: 1, classId: 1, dueDate: 1, maxScore: 1 })
      .lean<AssignmentLite>()
      .exec();
    if (!row) this.notFound();
    return row;
  }

  /** Admin luôn qua (kể cả bài tập của lớp đã xoá); giáo viên phải đang dạy lớp. */
  private async assertCanManage(actor: Actor, classId: unknown): Promise<void> {
    if (this.authz.isAdmin(actor)) return;
    await this.authz.assertCanTeachClass(actor, toIdString(classId) ?? '');
  }

  private assertDueInFuture(dueDate: string | Date) {
    if (new Date(dueDate).getTime() <= Date.now()) {
      throw new BadRequestException({
        statusCode: 400,
        code: ASSIGNMENT_ERROR.DUE_IN_PAST,
        message: ASSIGNMENT_ERROR_MESSAGE.DUE_IN_PAST,
      });
    }
  }

  private countSubmissions(assignmentId: Types.ObjectId) {
    return this.submissionModel.countDocuments({ assignmentId }).exec();
  }

  /**
   * Số bài đã nộp và số bài đã nộp mà chưa chấm của từng bài tập, đếm trong một lần
   * đọc nên hai số luôn khớp nhau. "Chưa chấm" như ở màn chấm bài.
   */
  private async countSubmitted(
    assignmentIds: Types.ObjectId[],
  ): Promise<Map<string, SubmissionCounts>> {
    const rows = await this.submissionModel
      .aggregate<{ _id: Types.ObjectId } & SubmissionCounts>([
        { $match: { assignmentId: { $in: assignmentIds } } },
        {
          $group: {
            _id: '$assignmentId',
            submissionCount: { $sum: 1 },
            ungradedCount: {
              $sum: { $cond: [{ $eq: ['$graded', true] }, 0, 1] },
            },
          },
        },
      ])
      .exec();
    return new Map(
      rows.map(({ _id, submissionCount, ungradedCount }) => [
        String(_id),
        { submissionCount, ungradedCount },
      ]),
    );
  }

  /** Số học sinh đã có điểm của bài. */
  private async countGradedStudents(assignmentId: Types.ObjectId): Promise<number> {
    const ids = await this.gradeModel.distinct('studentId', { assignmentId }).exec();
    return ids.length;
  }

  /**
   * Trường của người tạo bài được trả về. HS/PH chỉ nhận tên, không lộ email GV;
   * admin/GV giữ như cũ (name email).
   */
  private creatorFields(actor: Actor): string {
    return actor.role === UserRole.Admin || actor.role === UserRole.Teacher
      ? 'name email'
      : 'name';
  }

  private populated(id: unknown, actor: Actor) {
    return this.assignmentModel
      .findById(id)
      .populate('classId', 'name')
      .populate('subjectId', 'name')
      .populate('createdBy', this.creatorFields(actor));
  }

  /**
   * Tạo bài tập/bài kiểm tra mới
   */
  async create(actor: Actor, dto: CreateAssignmentDto) {
    await this.authz.assertCanTeachClass(actor, dto.classId);
    this.assertDueInFuture(dto.dueDate);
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

    return this.populated(assignment._id, actor).exec();
  }

  /**
   * GET /assignments.
   * - Giáo viên: bài của mọi lớp đang dạy (ai tạo cũng được); lớp không dạy thì không thấy.
   * - Admin: giữ như cũ, bài do chính admin tạo.
   */
  async findForManager(
    actor: Actor,
  ): Promise<Array<Assignment & SubmissionCounts>> {
    let filter: Record<string, unknown>;
    if (actor.role === UserRole.Teacher) {
      const classIds = [...(await this.authz.getTaughtClassIds(actor))];
      if (classIds.length === 0) return [];
      filter = { classId: { $in: idVariantsOf(classIds) } };
    } else {
      filter = { createdBy: new Types.ObjectId(actor.id) };
    }
    const assignments = await this.assignmentModel
      .find(filter)
      .populate('classId', 'name')
      .populate('subjectId', 'name')
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 })
      .exec();
    const counts = await this.countSubmitted(assignments.map((a) => a._id));
    return assignments.map((a) => ({
      ...a.toJSON(),
      ...(counts.get(String(a._id)) ?? NO_SUBMISSIONS),
    }));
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
      .populate('createdBy', this.creatorFields(actor))
      .sort({ dueDate: -1 })
      .exec();
  }

  /**
   * Lấy bài tập theo ID (chỉ người thuộc lớp của bài tập).
   * Admin/giáo viên nhận thêm submissionCount (số bài nộp) và gradedCount (số HS đã có điểm).
   */
  async findOne(actor: Actor, id: string) {
    const lite = await this.loadLite(id);
    if (!this.authz.isAdmin(actor)) {
      await this.authz.assertClassMember(actor, toIdString(lite.classId) ?? '');
    }
    const assignment = await this.populated(id, actor).exec();
    if (!assignment) this.notFound();

    if (actor.role !== UserRole.Admin && actor.role !== UserRole.Teacher) {
      return assignment;
    }
    const [submissionCount, gradedCount] = await Promise.all([
      this.countSubmissions(lite._id),
      this.countGradedStudents(lite._id),
    ]);
    return { ...assignment.toObject(), submissionCount, gradedCount };
  }

  /**
   * Cập nhật bài tập.
   * - Đổi lớp: phải có quyền với lớp mới, và bài chưa có bài nộp.
   * - Đổi điểm tối đa: bài chưa có điểm.
   * - Đổi hạn nộp: hạn mới ở tương lai; báo HS/PH của lớp.
   */
  async update(actor: Actor, id: string, dto: UpdateAssignmentDto) {
    const current = await this.loadLite(id);
    await this.assertCanManage(actor, current.classId);

    const classChanged = !!dto.classId && !sameId(dto.classId, current.classId);
    if (classChanged) {
      await this.authz.assertCanTeachClass(actor, dto.classId!);
    }

    const newDue = dto.dueDate ? new Date(dto.dueDate) : null;
    const dueChanged =
      !!newDue && newDue.getTime() !== (current.dueDate ? new Date(current.dueDate).getTime() : NaN);
    if (dueChanged) this.assertDueInFuture(newDue);

    if (classChanged && (await this.countSubmissions(current._id)) > 0) {
      throw new ConflictException({
        statusCode: 409,
        code: ASSIGNMENT_ERROR.HAS_SUBMISSIONS,
        message: ASSIGNMENT_ERROR_MESSAGE.HAS_SUBMISSIONS_MOVE,
      });
    }
    const maxChanged = dto.maxScore !== undefined && dto.maxScore !== current.maxScore;
    if (maxChanged && (await this.countGradedStudents(current._id)) > 0) {
      throw new ConflictException({
        statusCode: 409,
        code: ASSIGNMENT_ERROR.HAS_GRADES,
        message: ASSIGNMENT_ERROR_MESSAGE.HAS_GRADES,
      });
    }

    const updateData: Record<string, unknown> = { ...dto };
    if (dto.classId) updateData.classId = new Types.ObjectId(dto.classId);
    if (dto.subjectId) updateData.subjectId = new Types.ObjectId(dto.subjectId);
    if (newDue) updateData.dueDate = newDue;

    const updated = await this.assignmentModel
      .findByIdAndUpdate(id, updateData, { new: true })
      .populate('classId', 'name')
      .populate('subjectId', 'name')
      .populate('createdBy', 'name email')
      .exec();

    if (!updated) this.notFound();

    // Lỗi gửi thông báo chỉ ghi log (xem AssignmentNotificationsService).
    const plain = { _id: current._id, title: updated.title, dueDate: updated.dueDate };
    if (classChanged) {
      // Lớp mới chưa biết bài này: báo như bài mới (đã kèm hạn nộp hiện tại).
      await this.assignmentNotifications.notifyNewAssignment({ ...plain, classId: dto.classId });
    } else if (dueChanged) {
      await this.assignmentNotifications.notifyDueDateChanged({
        ...plain,
        classId: current.classId,
      });
    }

    return updated;
  }

  /**
   * Xóa bài tập. Đã có bài nộp thì không xoá (409).
   */
  async remove(actor: Actor, id: string) {
    const current = await this.loadLite(id);
    await this.assertCanManage(actor, current.classId);
    if ((await this.countSubmissions(current._id)) > 0) {
      throw new ConflictException({
        statusCode: 409,
        code: ASSIGNMENT_ERROR.HAS_SUBMISSIONS,
        message: ASSIGNMENT_ERROR_MESSAGE.HAS_SUBMISSIONS_DELETE,
      });
    }
    const deleted = await this.assignmentModel.findByIdAndDelete(id).exec();

    if (!deleted) this.notFound();

    await this.removePendingSubmissionFiles(deleted._id);

    return { message: 'Đã xoá bài tập', id };
  }

  /**
   * File HS đã tải lên nhưng chưa nộp cho bài tập vừa xoá: không gắn được vào bài nộp nào nữa.
   * Xoá bản ghi trước, xoá file sau. Xoá file lỗi thì chỉ ghi log tên lưu (không ném lỗi);
   * `npm run submissions:orphans` sẽ liệt kê lại file còn sót.
   */
  private async removePendingSubmissionFiles(assignmentId: Types.ObjectId) {
    const pending = await this.submissionFileModel
      .find({ assignmentId, submissionId: { $exists: false } })
      .select('_id storedName')
      .lean<Array<{ _id: Types.ObjectId; storedName: string }>>()
      .exec();
    if (pending.length === 0) return;

    await this.submissionFileModel
      .deleteMany({
        _id: { $in: pending.map((f) => f._id) },
        submissionId: { $exists: false },
      })
      .exec();

    const dir = submissionFilesDir();
    await Promise.all(
      pending.map((f) =>
        unlink(join(dir, f.storedName)).catch((err: NodeJS.ErrnoException) => {
          if (err?.code !== 'ENOENT') {
            this.logger.warn(`Không xoá được file bài nộp chờ: ${f.storedName}`);
          }
        }),
      ),
    );
  }
}
