import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Submission,
  SubmissionDocument,
  SubmissionStatus,
  SUBMISSION_MAX_FILES,
} from './schemas/submission.schema';
import { CreateSubmissionDto } from './dto/create-submission.dto';
import { Assignment, AssignmentDocument } from '../assignments/schemas/assignment.schema';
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

/**
 * Quyền xem bài nộp (SEC-04):
 * - Admin: tất cả.
 * - Học sinh: bài của mình.
 * - Phụ huynh: bài của con.
 * - Giáo viên: bài thuộc bài tập của lớp mình dạy.
 * Không có quyền hoặc id sai => 404, không lộ bản ghi có tồn tại hay không.
 */
@Injectable()
export class SubmissionsService {
  constructor(
    @InjectModel(Submission.name)
    private readonly submissionModel: Model<SubmissionDocument>,
    @InjectModel(Assignment.name)
    private readonly assignmentModel: Model<AssignmentDocument>,
    private readonly authz: AccessPolicyService,
  ) {}

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  private async loadAssignmentClass(
    assignmentId: unknown,
  ): Promise<{ _id: Types.ObjectId; classId: unknown; dueDate: Date } | null> {
    const id = toIdString(assignmentId);
    if (!id || !isObjectIdString(id)) return null;
    return this.assignmentModel
      .findById(id, { classId: 1, dueDate: 1 })
      .lean<{ _id: Types.ObjectId; classId: unknown; dueDate: Date }>()
      .exec();
  }

  /** Id bài tập thuộc các lớp giáo viên đang dạy. */
  private async taughtAssignmentIds(a: Actor): Promise<Types.ObjectId[]> {
    const classIds = await this.authz.getTaughtClassIds(a);
    if (classIds.size === 0) return [];
    const rows = await this.assignmentModel
      .aggregate<{ _id: Types.ObjectId }>([
        { $match: { classId: { $in: idVariantsOf(classIds) } } },
        { $project: { _id: 1 } },
      ])
      .exec();
    return rows.map((r) => r._id);
  }

  /**
   * Bộ lọc bài nộp của một học sinh theo quyền người gọi.
   * HS/PH không có quyền => 404; GV chỉ thấy bài của lớp mình (có thể rỗng).
   */
  private async studentSubmissionFilter(a: Actor, studentId: string) {
    if (!isObjectIdString(studentId)) this.notFound();
    const filter: Record<string, unknown> = {
      studentId: new Types.ObjectId(studentId),
    };
    if (this.authz.isAdmin(a)) return filter;
    if (a.role === UserRole.Teacher) {
      filter.assignmentId = { $in: await this.taughtAssignmentIds(a) };
      return filter;
    }
    // Học sinh (chính mình) hoặc phụ huynh (con mình); vai trò khác bị chặn ở đây.
    await this.authz.assertCanViewStudent(a, studentId);
    return filter;
  }

  private async canViewSubmission(
    a: Actor,
    sub: { studentId: unknown; assignmentId: unknown },
  ): Promise<boolean> {
    if (this.authz.isAdmin(a)) return true;
    switch (a.role) {
      case UserRole.Student:
        return sameId(sub.studentId, a.id);
      case UserRole.Parent:
        return this.authz.isParentOf(a, sub.studentId);
      case UserRole.Teacher: {
        const assignment = await this.loadAssignmentClass(sub.assignmentId);
        return (
          !!assignment &&
          (await this.authz.isTeacherOfClass(a, toIdString(assignment.classId) ?? ''))
        );
      }
      default:
        return false;
    }
  }

  /**
   * Nộp bài - Logic xác định submitted hoặc late.
   * Học sinh chỉ nộp được bài tập của lớp mình đang học.
   */
  async create(actor: Actor, dto: CreateSubmissionDto) {
    // 1. Lấy bài tập và kiểm học sinh thuộc lớp của bài tập
    const assignment = await this.loadAssignmentClass(dto.assignmentId);
    if (!assignment) this.notFound();
    const classId = toIdString(assignment.classId);
    if (!classId || !(await this.authz.isStudentInClass(actor.id, classId, actor))) {
      this.notFound();
    }
    const studentId = new Types.ObjectId(actor.id);

    // 2. Check xem học sinh đã nộp bài này chưa
    const existing = await this.submissionModel
      .findOne({
        assignmentId: assignment._id,
        studentId,
      })
      .exec();

    if (existing) {
      throw new BadRequestException('You have already submitted this assignment');
    }

    // 3. Bài làm: chữ và/hoặc file (fileUrl cũ gộp vào fileUrls, bỏ trùng)
    const content = dto.content?.trim() || undefined;
    const fileUrls = [
      ...new Set([...(dto.fileUrls ?? []), ...(dto.fileUrl ? [dto.fileUrl] : [])]),
    ];
    if (fileUrls.length > SUBMISSION_MAX_FILES) {
      throw new BadRequestException(
        `Tối đa ${SUBMISSION_MAX_FILES} file cho một bài nộp`,
      );
    }
    if (!content && fileUrls.length === 0) {
      throw new BadRequestException(
        'Bài nộp cần có nội dung bài làm hoặc ít nhất một file',
      );
    }

    // 4. Xác định status: submitted (đúng hạn) hoặc late (trễ)
    const now = new Date();
    const dueDate = new Date(assignment.dueDate);
    const status: SubmissionStatus = now <= dueDate
      ? SubmissionStatus.Submitted
      : SubmissionStatus.Late;

    // 5. Tạo submission
    const submission = new this.submissionModel({
      assignmentId: assignment._id,
      studentId,
      content,
      fileUrls: fileUrls.length ? fileUrls : undefined,
      fileUrl: fileUrls[0], // tương thích client cũ
      submittedAt: now,
      status,
    });

    await submission.save();

    // 6. Populate và trả về
    return this.submissionModel
      .findById(submission._id)
      .populate('assignmentId', 'title dueDate maxScore type')
      .populate('studentId', 'name email')
      .exec();
  }

  /**
   * Lấy danh sách submissions theo assignment
   * (Admin, hoặc giáo viên của lớp có bài tập này)
   */
  async findByAssignment(actor: Actor, assignmentId: string) {
    const assignment = await this.loadAssignmentClass(assignmentId);
    if (!assignment) this.notFound();
    if (!this.authz.isAdmin(actor)) {
      const classId = toIdString(assignment.classId);
      if (!classId) this.notFound();
      await this.authz.assertCanTeachClass(actor, classId);
    }
    return this.submissionModel
      .find({ assignmentId: assignment._id })
      .populate('studentId', 'name email')
      .populate('assignmentId', 'title dueDate')
      .sort({ submittedAt: -1 })
      .exec();
  }

  /**
   * Lấy lịch sử nộp bài của học sinh
   */
  async findByStudent(actor: Actor, studentId: string) {
    const filter = await this.studentSubmissionFilter(actor, studentId);
    return this.submissionModel
      .find(filter)
      .populate('assignmentId', 'title dueDate maxScore type')
      .sort({ submittedAt: -1 })
      .exec();
  }

  /**
   * Lấy chi tiết một submission
   */
  async findOne(actor: Actor, id: string) {
    if (!isObjectIdString(id)) this.notFound();
    const raw = await this.submissionModel
      .findById(id, { studentId: 1, assignmentId: 1 })
      .lean()
      .exec();
    if (!raw || !(await this.canViewSubmission(actor, raw))) this.notFound();

    const submission = await this.submissionModel
      .findById(id)
      .populate('assignmentId', 'title dueDate maxScore type description')
      .populate('studentId', 'name email')
      .exec();

    if (!submission) this.notFound();

    return submission;
  }

  /**
   * Thống kê submission của học sinh
   * (Để tính chăm chỉ cho leaderboard). Giáo viên chỉ tính bài của lớp mình.
   */
  async getStudentStats(actor: Actor, studentId: string) {
    const filter = await this.studentSubmissionFilter(actor, studentId);
    const submissions = await this.submissionModel
      .find(filter, { status: 1 })
      .lean()
      .exec();

    const total = submissions.length;
    const onTime = submissions.filter(s => s.status === SubmissionStatus.Submitted).length;
    const late = submissions.filter(s => s.status === SubmissionStatus.Late).length;
    const onTimeRate = total > 0 ? Math.round((onTime / total) * 100) : 0;

    return {
      total,
      onTime,
      late,
      onTimeRate,
    };
  }
}
