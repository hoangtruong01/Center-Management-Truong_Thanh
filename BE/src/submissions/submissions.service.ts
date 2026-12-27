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
  submissionFiles,
} from './schemas/submission.schema';
import {
  SubmissionFile,
  SubmissionFileDocument,
  SUBMISSION_FILE_REF,
} from './schemas/submission-file.schema';
import { CreateSubmissionDto } from './dto/create-submission.dto';
import { Grade, GradeDocument } from '../grades/schemas/grade.schema';
import {
  SubmissionFileInfo,
  describeFiles,
  loadUploadedFileInfos,
} from './submission-file-info';

/** Mã lỗi cố định trong body { statusCode, code, message }: app dựa vào mã, không dựa vào câu chữ. */
export const SUBMISSION_ERROR = {
  ALREADY_SUBMITTED: 'ALREADY_SUBMITTED',
  SUBMISSION_EMPTY: 'SUBMISSION_EMPTY',
  TOO_MANY_FILES: 'TOO_MANY_FILES',
  INVALID_ATTACHMENT: 'INVALID_ATTACHMENT',
} as const;

/** Bài nộp trả về client, kèm điểm và nhận xét (null khi chưa chấm). */
export type SubmissionView = Record<string, unknown> & {
  /** Tên thật, loại, dung lượng của từng file trong fileUrls (cùng thứ tự). */
  files: SubmissionFileInfo[];
  score: number | null;
  maxScore: number | null;
  feedback: string | null;
  gradedAt: Date | null;
};
import { Assignment, AssignmentDocument } from '../assignments/schemas/assignment.schema';
import { UserRole } from '../common/enums/role.enum';
import { isDuplicateKeyError } from '../common/mongo/duplicate-key';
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
    @InjectModel(SubmissionFile.name)
    private readonly fileModel: Model<SubmissionFileDocument>,
    @InjectModel(Grade.name)
    private readonly gradeModel: Model<GradeDocument>,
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

  /** Dùng chung cho xem bài nộp và tải file bài nộp. */
  async canViewSubmission(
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
  /**
   * Bài tập học sinh được nộp: phải thuộc lớp học sinh đang học, nếu không => 404.
   * Dùng cho nộp bài và tải file bài nộp.
   */
  async loadSubmittableAssignment(actor: Actor, assignmentId: unknown) {
    const assignment = await this.loadAssignmentClass(assignmentId);
    if (!assignment) this.notFound();
    const classId = toIdString(assignment.classId);
    if (!classId || !(await this.authz.isStudentInClass(actor.id, classId, actor))) {
      this.notFound();
    }
    return assignment;
  }

  async hasSubmitted(studentId: string, assignmentId: Types.ObjectId): Promise<boolean> {
    const found = await this.submissionModel
      .exists({ assignmentId, studentId: new Types.ObjectId(studentId) })
      .exec();
    return !!found;
  }

  private alreadySubmitted(): never {
    throw new BadRequestException({
      statusCode: 400,
      code: SUBMISSION_ERROR.ALREADY_SUBMITTED,
      message: 'Bạn đã nộp bài tập này rồi',
    });
  }

  async create(actor: Actor, dto: CreateSubmissionDto) {
    // 1. Lấy bài tập và kiểm học sinh thuộc lớp của bài tập
    const assignment = await this.loadSubmittableAssignment(actor, dto.assignmentId);
    const studentId = new Types.ObjectId(actor.id);

    // 2. Check xem học sinh đã nộp bài này chưa
    if (await this.hasSubmitted(actor.id, assignment._id)) this.alreadySubmitted();

    // 3. Bài làm: chữ và/hoặc file (fileUrl cũ gộp vào fileUrls, bỏ trùng)
    const content = dto.content?.trim() || undefined;
    const fileUrls = [
      ...new Set([...(dto.fileUrls ?? []), ...(dto.fileUrl ? [dto.fileUrl] : [])]),
    ];
    if (fileUrls.length > SUBMISSION_MAX_FILES) {
      throw new BadRequestException({
        statusCode: 400,
        code: SUBMISSION_ERROR.TOO_MANY_FILES,
        message: `Tối đa ${SUBMISSION_MAX_FILES} file cho một bài nộp`,
      });
    }
    if (!content && fileUrls.length === 0) {
      throw new BadRequestException({
        statusCode: 400,
        code: SUBMISSION_ERROR.SUBMISSION_EMPTY,
        message: 'Bài nộp cần có nội dung bài làm hoặc ít nhất một file',
      });
    }

    // File tải lên qua /submissions/upload: phải của chính học sinh, đúng bài tập, chưa gắn bài nộp khác
    const uploadedIds = fileUrls
      .map((u) => SUBMISSION_FILE_REF.exec(u)?.[1])
      .filter((id): id is string => !!id)
      .map((id) => new Types.ObjectId(id));
    if (uploadedIds.length > 0) {
      const owned = await this.fileModel
        .countDocuments({
          _id: { $in: uploadedIds },
          ownerId: studentId,
          assignmentId: assignment._id,
          submissionId: { $exists: false },
        })
        .exec();
      if (owned !== uploadedIds.length) {
        throw new BadRequestException({
          statusCode: 400,
          code: SUBMISSION_ERROR.INVALID_ATTACHMENT,
          message:
            'File đính kèm không hợp lệ. Hãy tải file lên lại cho bài tập này',
        });
      }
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

    try {
      await submission.save();
    } catch (err) {
      // Bấm nộp 2 lần cùng lúc: cả hai cùng qua bước 2, unique index chặn lần sau.
      if (isDuplicateKeyError(err)) this.alreadySubmitted();
      throw err;
    }

    if (uploadedIds.length > 0) {
      await this.fileModel
        .updateMany({ _id: { $in: uploadedIds } }, { $set: { submissionId: submission._id } })
        .exec();
    }

    // 6. Populate và trả về (cùng dạng với GET: có files, score...)
    const saved = await this.submissionModel
      .findById(submission._id)
      .populate('assignmentId', 'title dueDate maxScore type')
      .populate('studentId', 'name email')
      .exec();
    if (!saved) this.notFound();
    const [view] = await this.withGrades([saved]);
    return view;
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
    const docs = await this.submissionModel
      .find({ assignmentId: assignment._id })
      .populate('studentId', 'name email')
      .populate('assignmentId', 'title dueDate')
      .sort({ submittedAt: -1 })
      .exec();
    return this.withGrades(docs);
  }

  /**
   * Lấy lịch sử nộp bài của học sinh
   */
  async findByStudent(actor: Actor, studentId: string) {
    const filter = await this.studentSubmissionFilter(actor, studentId);
    const docs = await this.submissionModel
      .find(filter)
      .populate('assignmentId', 'title dueDate maxScore type')
      .sort({ submittedAt: -1 })
      .exec();
    return this.withGrades(docs);
  }

  /**
   * Gắn điểm và nhận xét của giáo viên vào bài nộp (bản ghi grades cùng học sinh + bài tập):
   * score, maxScore, feedback, gradedAt; null khi chưa chấm.
   * Giữ field cũ grade/graded để client cũ không đổi.
   */
  private async withGrades(docs: SubmissionDocument[]): Promise<SubmissionView[]> {
    if (docs.length === 0) return [];
    const keyOf = (studentId: unknown, assignmentId: unknown) =>
      `${toIdString(studentId)}:${toIdString(assignmentId)}`;
    const or = docs.map((d) => ({
      studentId: new Types.ObjectId(toIdString(d.studentId) ?? undefined),
      assignmentId: new Types.ObjectId(toIdString(d.assignmentId) ?? undefined),
    }));
    const grades = await this.gradeModel
      .find(
        { $or: or },
        { studentId: 1, assignmentId: 1, score: 1, maxScore: 1, feedback: 1, gradedAt: 1 },
      )
      .sort({ gradedAt: -1 })
      .lean<Pick<Grade, 'studentId' | 'assignmentId' | 'score' | 'maxScore' | 'feedback' | 'gradedAt'>[]>()
      .exec();
    const latest = new Map<string, (typeof grades)[number]>();
    for (const g of grades) {
      const key = keyOf(g.studentId, g.assignmentId);
      if (!latest.has(key)) latest.set(key, g);
    }
    const uploaded = await loadUploadedFileInfos(
      this.fileModel,
      docs.flatMap((d) => submissionFiles(d)),
    );

    return docs.map((d) => {
      const json = d.toJSON() as unknown as SubmissionView;
      json.files = describeFiles(submissionFiles(d), uploaded);
      const g = latest.get(keyOf(d.studentId, d.assignmentId));
      const assignmentMax = (d.assignmentId as unknown as { maxScore?: number } | null)?.maxScore;
      if (g) {
        json.score = g.score;
        json.maxScore = g.maxScore;
        json.feedback = g.feedback ?? null;
        json.gradedAt = g.gradedAt;
      } else if (d.graded && typeof d.grade === 'number') {
        // Bài cũ: chỉ có điểm trên bài nộp, không có bản ghi điểm
        json.score = d.grade;
        json.maxScore = d.maxScore ?? assignmentMax ?? null;
        json.feedback = null;
        json.gradedAt = null;
      } else {
        json.score = null;
        json.maxScore = d.maxScore ?? assignmentMax ?? null;
        json.feedback = null;
        json.gradedAt = null;
      }
      return json;
    });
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

    const [view] = await this.withGrades([submission]);
    return view;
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
