import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { SessionStatus } from '../sessions/dto/create-session.dto';
import { Session, SessionDocument } from '../sessions/schemas/session.schema';
import { Model, Types } from 'mongoose';
import { Grade, GradeDocument, GradeType } from './schemas/grade.schema';
import {
  GradingSheet,
  GradingSheetDocument,
} from './schemas/grading-sheet.schema';
import { GradeAssignmentDto } from './dto/grade-assignment.dto';
import { CreateManualGradeDto } from './dto/create-manual-grade.dto';
import { CreateGradingSheetDto } from './dto/create-grading-sheet.dto';
import { BulkGradeDto } from './dto/bulk-grade.dto';
import {
  LeaderboardQueryDto,
  ScoreLeaderboardItem,
  AttendanceLeaderboardItem,
  LeaderboardResponse,
  PublicLeaderboardResponse,
  PUBLIC_LEADERBOARD_LIMIT,
  clampLeaderboardLimit,
} from './dto/leaderboard.dto';
import {
  gradeAverage,
  groupAverage10,
  type GradeAverage,
} from './grade-average';
import { UserRole } from '../common/enums/role.enum';
import { retryOnDuplicateKey } from '../common/mongo/duplicate-key';
import { UserDocument, User } from '../users/schemas/user.schema';
import {
  Submission,
  SubmissionDocument,
} from '../submissions/schemas/submission.schema';
import {
  Assignment,
  AssignmentDocument,
} from '../assignments/schemas/assignment.schema';
import { AssignmentNotificationsService } from '../assignments/assignment-notifications.service';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import {
  Attendance,
  AttendanceDocument,
} from '../attendance/schemas/attendance.schema';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  isObjectIdString,
  toIdString,
} from '../common/authz';

/** Mã lỗi cố định trong body { statusCode, code, message } để app không dựa vào câu chữ. */
export const GRADE_ERROR = {
  SCORE_EXCEEDS_MAX: 'SCORE_EXCEEDS_MAX',
} as const;

/** GET /grades/student/:id/summary. */
export interface StudentGradeSummary extends GradeAverage {
  byClass: Array<{
    classId: string;
    average10: number | null;
    /** null: chưa có điểm ở lớp này, hoặc đã rời lớp. */
    rank: number | null;
    /** Sĩ số hiện tại; null khi HS đã rời lớp. */
    classSize: number | null;
  }>;
}

/** Học sinh được tính ở bảng xếp hạng chung và ở điểm trung bình toàn trường. */
const LEADERBOARD_STUDENTS = { role: UserRole.Student, status: 'active' };

/** Gán hạng cho danh sách đã xếp giảm dần: bằng nhau thì cùng hạng, người sau nhảy hạng (1, 2, 2, 4). */
function assignRanks<T extends { rank: number }>(
  rows: T[],
  valueOf: (row: T) => number,
): void {
  rows.forEach((row, i) => {
    const above = rows[i - 1];
    row.rank = above && valueOf(above) === valueOf(row) ? above.rank : i + 1;
  });
}

@Injectable()
export class GradesService {
  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  constructor(
    @InjectModel(Grade.name)
    private readonly gradeModel: Model<GradeDocument>,
    @InjectModel(GradingSheet.name)
    private readonly gradingSheetModel: Model<GradingSheetDocument>,
    @InjectModel(Submission.name)
    private readonly submissionModel: Model<SubmissionDocument>,
    @InjectModel(Assignment.name)
    private readonly assignmentModel: Model<AssignmentDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classModel: Model<ClassDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectModel(Attendance.name)
    private readonly attendanceModel: Model<AttendanceDocument>,
    @InjectModel(Session.name)
    private readonly sessionModel: Model<SessionDocument>,
    private readonly authz: AccessPolicyService,
    private readonly assignmentNotifications: AssignmentNotificationsService,
  ) {}

  // ==================== GRADING SHEET METHODS ====================

  /**
   * Tạo bài chấm điểm mới
   */
  async createGradingSheet(actor: Actor, dto: CreateGradingSheetDto) {
    // Admin hoặc GV của lớp; lớp không có / không dạy => 404.
    await this.authz.assertCanTeachClass(actor, dto.classId);

    const gradingSheet = new this.gradingSheetModel({
      title: dto.title,
      description: dto.description,
      classId: new Types.ObjectId(dto.classId),
      category: dto.category,
      maxScore: dto.maxScore,
      createdBy: new Types.ObjectId(actor.id),
    });

    await gradingSheet.save();

    return this.gradingSheetModel
      .findById(gradingSheet._id)
      .populate('classId', 'name')
      .populate('createdBy', 'name email')
      .exec();
  }

  /**
   * Lấy danh sách bài chấm điểm của teacher
   */
  async getTeacherGradingSheets(teacherId: string) {
    return this.gradingSheetModel
      .find({ createdBy: new Types.ObjectId(teacherId) })
      .populate('classId', 'name studentIds')
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 })
      .exec();
  }

  /**
   * Lấy chi tiết bài chấm điểm + danh sách học sinh với điểm
   */
  /** Người tạo bảng điểm, admin, hoặc GV đang dạy lớp của bảng. Không thì 404. */
  private async assertCanUseSheet(
    actor: Actor,
    sheet: { createdBy?: unknown; classId?: unknown },
  ): Promise<void> {
    if (this.authz.isAdmin(actor)) return;
    if (toIdString(sheet.createdBy) === actor.id) return;
    const classId = toIdString(sheet.classId);
    if (!classId || !(await this.authz.canTeachClass(actor, classId))) {
      this.notFound();
    }
  }

  async getGradingSheetWithStudents(actor: Actor, gradingSheetId: string) {
    if (!isObjectIdString(gradingSheetId)) this.notFound();
    const raw = await this.gradingSheetModel
      .findById(gradingSheetId, { createdBy: 1, classId: 1 })
      .lean()
      .exec();
    if (!raw) this.notFound();
    await this.assertCanUseSheet(actor, raw);

    const gradingSheet = await this.gradingSheetModel
      .findById(gradingSheetId)
      .populate('classId', 'name')
      .populate('createdBy', 'name')
      .exec();

    if (!gradingSheet) this.notFound();

    // Lấy danh sách học sinh của lớp
    const classDoc = await this.classModel
      .findById(gradingSheet.classId)
      .populate('studentIds', 'name email studentCode')
      .exec();

    if (!classDoc) {
      throw new NotFoundException('Không tìm thấy lớp học');
    }

    // Lấy điểm đã chấm cho grading sheet này
    const grades = await this.gradeModel
      .find({ gradingSheetId: new Types.ObjectId(gradingSheetId) })
      .exec();

    // Map điểm vào từng học sinh
    const students = (classDoc.studentIds || []).map((student: any) => {
      const grade = grades.find(
        (g) => g.studentId.toString() === student._id.toString(),
      );
      return {
        _id: student._id,
        name: student.name,
        email: student.email,
        studentCode: student.studentCode,
        score: grade?.score ?? null,
        feedback: grade?.feedback ?? null,
        graded: !!grade,
        gradedAt: grade?.gradedAt ?? null,
      };
    });

    return {
      gradingSheet,
      students,
      summary: {
        total: students.length,
        graded: grades.length,
        pending: students.length - grades.length,
      },
    };
  }

  /**
   * Chấm điểm hàng loạt cho nhiều học sinh
   */
  async bulkGradeStudents(
    actor: Actor,
    gradingSheetId: string,
    dto: BulkGradeDto,
  ) {
    if (!isObjectIdString(gradingSheetId)) this.notFound();
    const gradingSheet = await this.gradingSheetModel
      .findById(gradingSheetId)
      .exec();
    if (!gradingSheet) this.notFound();

    // Người tạo bảng điểm vẫn phải đang dạy lớp (hoặc là admin) mới được ghi điểm.
    if (!this.authz.isAdmin(actor)) {
      await this.authz.assertCanTeachClass(
        actor,
        toIdString(gradingSheet.classId)!,
      );
    }
    // Mọi học sinh phải thuộc lớp của bảng điểm.
    await this.authz.assertStudentsInClass(
      dto.grades.map((g) => g.studentId),
      toIdString(gradingSheet.classId)!,
      actor,
    );
    // Kiểm hết điểm trước khi ghi, để không ghi dở một nửa.
    const over = dto.grades.find((g) => g.score > gradingSheet.maxScore);
    if (over) {
      throw new BadRequestException({
        statusCode: 400,
        code: GRADE_ERROR.SCORE_EXCEEDS_MAX,
        message: `Điểm không được lớn hơn điểm tối đa của bảng điểm (${gradingSheet.maxScore})`,
        maxScore: gradingSheet.maxScore,
        studentId: over.studentId,
      });
    }

    for (const gradeDto of dto.grades) {
      const key = {
        studentId: new Types.ObjectId(gradeDto.studentId),
        gradingSheetId: gradingSheet._id,
      };
      const set: Record<string, unknown> = {
        score: gradeDto.score,
        gradedAt: new Date(),
      };
      const update: Record<string, unknown> = {
        $set: set,
        $setOnInsert: {
          classId: gradingSheet.classId,
          maxScore: gradingSheet.maxScore,
          type: GradeType.Manual,
          category: gradingSheet.category,
          gradedBy: new Types.ObjectId(actor.id),
        },
      };
      // Không gửi nhận xét = xoá nhận xét cũ (như trước).
      if (gradeDto.feedback) set.feedback = gradeDto.feedback;
      else update.$unset = { feedback: 1 };
      await retryOnDuplicateKey(() =>
        this.gradeModel
          .updateOne(key, update, { upsert: true, runValidators: true })
          .exec(),
      );
    }

    return {
      success: true,
      count: dto.grades.length,
      message: `Successfully graded ${dto.grades.length} students`,
    };
  }

  // ==================== OLD METHODS ====================

  /**
   * Nhập điểm tay - Không cần assignment/submission
   */
  async createManualGrade(actor: Actor, dto: CreateManualGradeDto) {
    // Admin hoặc GV của lớp, và học sinh phải thuộc lớp (không thì 404).
    await this.authz.assertCanTeachClass(actor, dto.classId);
    await this.authz.assertStudentsInClass([dto.studentId], dto.classId, actor);

    if (dto.score > dto.maxScore) {
      throw new BadRequestException({
        statusCode: 400,
        code: GRADE_ERROR.SCORE_EXCEEDS_MAX,
        message: `Điểm (${dto.score}) không được lớn hơn điểm tối đa (${dto.maxScore})`,
        maxScore: dto.maxScore,
      });
    }

    const grade = new this.gradeModel({
      studentId: new Types.ObjectId(dto.studentId),
      classId: new Types.ObjectId(dto.classId),
      subjectId: dto.subjectId ? new Types.ObjectId(dto.subjectId) : undefined,
      assignmentId: undefined,
      score: dto.score,
      maxScore: dto.maxScore,
      type: GradeType.Manual,
      category: dto.category,
      gradedBy: new Types.ObjectId(actor.id),
      gradedAt: new Date(),
      feedback: dto.feedback,
    });

    await grade.save();

    return this.gradeModel
      .findById(grade._id)
      .populate('studentId', 'name email')
      .populate('classId', 'name')
      .populate('subjectId', 'name')
      .populate('gradedBy', 'name')
      .exec();
  }

  /**
   * Chấm bài tập/kiểm tra (POST /grades/assignment). Chấm lần đầu thì tạo điểm;
   * đã có điểm thì cập nhật (chấm lại).
   * Quyền: admin, hoặc giáo viên dạy lớp của bài tập. Không có quyền hoặc id sai => 404.
   * feedback không gửi thì giữ nhận xét cũ; gửi chuỗi rỗng thì xoá nhận xét.
   */
  async gradeAssignment(
    actor: Actor,
    dto: GradeAssignmentDto,
  ): Promise<Record<string, unknown> & { regraded: boolean; previousScore: number | null }> {
    if (!isObjectIdString(dto.submissionId)) this.notFound();
    const submission = await this.submissionModel.findById(dto.submissionId).exec();
    if (!submission) this.notFound();

    const assignment = await this.assignmentModel
      .findById(submission.assignmentId, { classId: 1, subjectId: 1, maxScore: 1, title: 1 })
      .lean<{
        _id: Types.ObjectId;
        classId: Types.ObjectId;
        subjectId?: Types.ObjectId;
        maxScore: number;
        title?: string;
      }>()
      .exec();
    if (!assignment) this.notFound();
    if (!this.authz.isAdmin(actor)) {
      const classId = toIdString(assignment.classId);
      if (!classId) this.notFound();
      await this.authz.assertCanTeachClass(actor, classId);
    }

    if (dto.score > assignment.maxScore) {
      throw new BadRequestException({
        statusCode: 400,
        code: GRADE_ERROR.SCORE_EXCEEDS_MAX,
        message: `Điểm không được lớn hơn điểm tối đa của bài (${assignment.maxScore})`,
        maxScore: assignment.maxScore,
      });
    }

    const filter = {
      studentId: submission.studentId,
      assignmentId: assignment._id,
    };
    const now = new Date();
    const set: Record<string, unknown> = {
      classId: assignment.classId,
      score: dto.score,
      maxScore: assignment.maxScore,
      type: GradeType.Assignment,
      gradedBy: new Types.ObjectId(actor.id),
      gradedAt: now,
    };
    if (assignment.subjectId) set.subjectId = assignment.subjectId;
    const update: Record<string, unknown> = { $set: set };
    const feedback = dto.feedback?.trim();
    if (feedback) set.feedback = feedback;
    else if (dto.feedback !== undefined) update.$unset = { feedback: 1 };

    // Một lệnh duy nhất: có điểm rồi thì sửa (trả bản trước khi sửa), chưa có thì tạo.
    const existing = await retryOnDuplicateKey(() =>
      this.gradeModel
        .findOneAndUpdate(filter, update, {
          upsert: true,
          new: false,
          runValidators: true,
          sort: { gradedAt: -1 },
          projection: { _id: 1, score: 1 },
        })
        .lean<{ _id: Types.ObjectId; score: number } | null>()
        .exec(),
    );

    submission.graded = true;
    submission.grade = dto.score;
    submission.maxScore = assignment.maxScore;
    await submission.save();

    // Báo HS và PH "bài đã được chấm" (không ghi điểm); lỗi chỉ ghi log
    await this.assignmentNotifications.notifyGraded({
      assignmentId: assignment._id,
      assignmentTitle: assignment.title ?? 'Bài tập',
      submissionId: submission._id,
      studentId: submission.studentId,
      regradedAt: existing ? now : undefined,
    });

    const grade = await this.gradeModel
      .findOne(existing ? { _id: existing._id } : filter)
      .populate('studentId', 'name email')
      .populate('assignmentId', 'title type')
      .populate('classId', 'name')
      .populate('subjectId', 'name')
      .populate('gradedBy', 'name email')
      .exec();
    return {
      ...(grade?.toJSON() ?? {}),
      regraded: !!existing,
      previousScore: existing ? existing.score : null,
    };
  }

  // ==================== ĐỌC ĐIỂM (BE-02) ====================

  /** Điểm của một bài tập: admin hoặc GV đang dạy lớp của bài (G1-13). */
  async findByAssignment(actor: Actor, assignmentId: string) {
    if (!isObjectIdString(assignmentId)) this.notFound();
    const assignment = await this.assignmentModel
      .findById(assignmentId, { classId: 1 })
      .lean<{ classId?: unknown }>()
      .exec();
    if (!assignment) this.notFound();
    if (!this.authz.isAdmin(actor)) {
      const classId = toIdString(assignment.classId);
      if (!classId) this.notFound();
      await this.authz.assertCanTeachClass(actor, classId);
    }
    return this.gradeModel
      .find({ assignmentId: new Types.ObjectId(assignmentId) })
      .populate('studentId', 'name email')
      .populate('gradedBy', 'name')
      .sort({ gradedAt: -1 })
      .exec();
  }

  /**
   * Bộ lọc điểm của một học sinh theo người xem (G1-1): phải xem được HS
   * (chính HS, PH của con, GV đang dạy HS, admin). GV chỉ thấy điểm ở lớp mình dạy.
   */
  private async studentGradeFilter(
    actor: Actor,
    studentId: string,
    classId?: string,
  ): Promise<Record<string, unknown>> {
    if (!isObjectIdString(studentId)) this.notFound();
    if (classId !== undefined && !isObjectIdString(classId)) this.notFound();
    await this.authz.assertCanViewStudent(actor, studentId);

    const filter: Record<string, unknown> = {
      studentId: new Types.ObjectId(studentId),
    };
    const wanted = classId ? toIdString(classId)! : undefined;
    if (actor.role === UserRole.Teacher) {
      const taught = await this.authz.getTaughtClassIds(actor);
      if (wanted && !taught.has(wanted)) this.notFound();
      const ids = wanted ? [wanted] : [...taught];
      filter.classId = { $in: ids.map((id) => new Types.ObjectId(id)) };
    } else if (wanted) {
      filter.classId = new Types.ObjectId(wanted);
    }
    return filter;
  }

  async findByStudent(actor: Actor, studentId: string) {
    const filter = await this.studentGradeFilter(actor, studentId);
    return this.gradeModel
      .find(filter)
      .populate('assignmentId', 'title type dueDate')
      .populate('gradingSheetId', 'title category')
      .populate('classId', 'name')
      .populate('subjectId', 'name')
      .populate('gradedBy', 'name')
      .sort({ gradedAt: -1 })
      .exec();
  }

  async findByStudentInClass(actor: Actor, studentId: string, classId: string) {
    const filter = await this.studentGradeFilter(actor, studentId, classId);
    return this.gradeModel
      .find(filter)
      .populate('gradingSheetId', 'title category')
      .populate('gradedBy', 'name')
      .sort({ gradedAt: -1 })
      .exec();
  }

  async getStudentStats(actor: Actor, studentId: string) {
    const filter = await this.studentGradeFilter(actor, studentId);
    const grades = await this.gradeModel
      .find(filter)
      .select('score maxScore')
      .lean<Array<{ score: number; maxScore: number }>>()
      .exec();

    if (grades.length === 0) {
      return {
        totalGrades: 0,
        averageScore: 0,
        totalPoints: 0,
        maxPossiblePoints: 0,
      };
    }

    const totalPoints = grades.reduce((sum, g) => sum + g.score, 0);
    const maxPossiblePoints = grades.reduce((sum, g) => sum + g.maxScore, 0);
    const averageScore =
      maxPossiblePoints > 0
        ? Math.round((totalPoints / maxPossiblePoints) * 100)
        : 0;

    return {
      totalGrades: grades.length,
      averageScore,
      totalPoints,
      maxPossiblePoints,
    };
  }

  // ==================== XẾP HẠNG TRONG LỚP (G1-17) ====================

  /**
   * Số dùng để xếp hạng và tính đồng hạng: thang 10, 2 chữ số lẻ. Không trả ra ngoài: số hiển thị
   * lấy từ gradeAverage() (1 chữ số), nên hai em cùng hiện 8,3 vẫn có thể khác hạng.
   */
  private rankScore(score: number, maxScore: number): number {
    return maxScore > 0 ? parseFloat(((score / maxScore) * 10).toFixed(2)) : 0;
  }

  /** Tổng điểm và tổng điểm tối đa theo từng cặp lớp - học sinh. */
  private sumGrades(match: Record<string, unknown>) {
    return this.gradeModel
      .aggregate<{
        _id: { classId?: Types.ObjectId; studentId: Types.ObjectId };
        score: number;
        maxScore: number;
        count: number;
      }>([
        { $match: match },
        {
          $group: {
            _id: { classId: '$classId', studentId: '$studentId' },
            score: { $sum: '$score' },
            maxScore: { $sum: '$maxScore' },
            count: { $sum: 1 },
          },
        },
      ])
      .exec();
  }

  /**
   * Sĩ số và bảng hạng của các lớp; /ranking, /rank và /summary dùng chung hàm này.
   * - Chỉ xếp HS đang học trong lớp đã có điểm (LRN-10); điểm 0 thật vẫn có hạng.
   * - Bằng điểm thì cùng hạng, người sau nhảy hạng: 1, 2, 2, 4.
   * - Sĩ số bỏ tài khoản đã xoá mà id còn trong lớp, như ở danh sách lớp.
   */
  private async rankClasses(classIds: string[]) {
    const classes = await this.classModel
      .find({ _id: { $in: classIds.map((id) => new Types.ObjectId(id)) } })
      .select('studentIds')
      .lean<Array<{ _id: Types.ObjectId; studentIds?: unknown[] }>>()
      .exec();
    const membersOf = new Map(
      classes.map((c) => [
        c._id.toString(),
        new Set((c.studentIds ?? []).map((s) => toIdString(s))),
      ]),
    );
    const memberIds = [
      ...new Set([...membersOf.values()].flatMap((ids) => [...ids])),
    ]
      .filter((id): id is string => !!id)
      .map((id) => new Types.ObjectId(id));

    const [students, sums] = await Promise.all([
      this.userModel
        .find({ _id: { $in: memberIds } })
        .select('name studentCode avatar')
        .lean<
          Array<{
            _id: Types.ObjectId;
            name: string;
            studentCode?: string;
            avatar?: string;
          }>
        >()
        .exec(),
      this.sumGrades({
        classId: { $in: classes.map((c) => c._id) },
        studentId: { $in: memberIds },
      }),
    ]);
    const sumOf = new Map(
      sums.map((s) => [`${s._id.classId}:${s._id.studentId}`, s]),
    );

    return new Map(
      [...membersOf].map(([classId, members]) => {
        const inClass = students.filter((s) => members.has(s._id.toString()));
        const rankScores = new Map<string, number>();
        const rows = inClass.flatMap((student) => {
          const sum = sumOf.get(`${classId}:${student._id}`);
          if (!sum || sum.maxScore <= 0) return [];
          const id = student._id.toString();
          rankScores.set(id, this.rankScore(sum.score, sum.maxScore));
          return {
            studentId: id,
            studentName: student.name,
            studentCode: student.studentCode,
            avatar: student.avatar,
            averageScore: gradeAverage(sum.score, sum.maxScore).average10 ?? 0,
            totalGrades: sum.count,
            rank: 0,
          };
        });
        const rankOf = (row: { rank: number; studentId: string }) =>
          rankScores.get(row.studentId) ?? 0;
        rows.sort((a, b) => rankOf(b) - rankOf(a));
        assignRanks(rows, rankOf);
        return [classId, { classSize: inClass.length, rows }] as const;
      }),
    );
  }

  /** Bảng hạng của một lớp; không có lớp thì 404. */
  private async rankClass(classId: string) {
    const id = toIdString(classId)!;
    const ranking = (await this.rankClasses([id])).get(id);
    if (!ranking) this.notFound();
    return ranking;
  }

  /** HS: chỉ mình; PH: các con; GV/admin: null. Dùng để đánh dấu dòng "của tôi". */
  private async viewerStudentIds(actor: Actor): Promise<Set<string> | null> {
    if (actor.role === UserRole.Student) return new Set([actor.id]);
    if (actor.role === UserRole.Parent) {
      return new Set(await this.authz.getChildIds(actor));
    }
    return null;
  }

  /**
   * Xếp hạng trong lớp: thành viên lớp mới xem được (404 nếu không). Chỉ có HS đã có điểm.
   * HS/PH chỉ nhận hạng, tên, điểm TB và cờ isMe.
   */
  async getClassRanking(actor: Actor, classId: string) {
    if (!isObjectIdString(classId)) this.notFound();
    await this.authz.assertClassMember(actor, classId);
    const { rows } = await this.rankClass(classId);

    const own = await this.viewerStudentIds(actor);
    if (!own) return rows;
    return rows.map((r) => ({
      rank: r.rank,
      studentName: r.studentName,
      averageScore: r.averageScore,
      isMe: own.has(r.studentId),
    }));
  }

  /** Hạng của một HS trong lớp; chưa có điểm hoặc không học lớp này thì rank null. */
  async getStudentRankInClass(
    actor: Actor,
    studentId: string,
    classId: string,
  ) {
    if (!isObjectIdString(studentId) || !isObjectIdString(classId)) {
      this.notFound();
    }
    await this.authz.assertClassMember(actor, classId);
    await this.authz.assertCanViewStudent(actor, studentId);

    const { rows, classSize } = await this.rankClass(classId);
    const own = rows.find((r) => r.studentId === toIdString(studentId));
    return {
      rank: own?.rank ?? null,
      totalStudents: classSize,
      averageScore: own?.averageScore ?? 0,
      totalGrades: own?.totalGrades ?? 0,
    };
  }

  // ==================== TỔNG HỢP ĐIỂM CỦA HỌC SINH (LRN-02) ====================

  /**
   * Điểm TB chung, điểm TB và hạng ở từng lớp của một học sinh, trong một lần gọi.
   * - Quyền và phạm vi lớp như GET /grades/student/:id: GV chỉ thấy, chỉ tính lớp mình dạy.
   * - Hạng và sĩ số lấy từ rankClasses().
   * - Lớp HS đã rời vẫn có điểm TB, còn rank và classSize là null.
   */
  async getStudentSummary(
    actor: Actor,
    studentId: string,
  ): Promise<StudentGradeSummary> {
    const filter = await this.studentGradeFilter(actor, studentId);
    const own = toIdString(studentId)!;
    const taught =
      actor.role === UserRole.Teacher
        ? await this.authz.getTaughtClassIds(actor)
        : null;
    const [ownSums, enrolled] = await Promise.all([
      this.sumGrades(filter),
      this.authz.getEnrolledClassIds(own),
    ]);
    const rankings = await this.rankClasses(
      [...enrolled].filter((id) => !taught || taught.has(id)),
    );
    const ownIn = new Map(
      ownSums.map((s) => [toIdString(s._id.classId) ?? '', s]),
    );
    const classIds = [...new Set([...rankings.keys(), ...ownIn.keys()])]
      .filter((id) => id !== '')
      .sort();

    return {
      ...gradeAverage(
        ownSums.reduce((sum, s) => sum + s.score, 0),
        ownSums.reduce((sum, s) => sum + s.maxScore, 0),
      ),
      byClass: classIds.map((classId) => {
        const mine = ownIn.get(classId);
        const ranking = rankings.get(classId);
        return {
          classId,
          average10: mine
            ? gradeAverage(mine.score, mine.maxScore).average10
            : null,
          rank: ranking?.rows.find((r) => r.studentId === own)?.rank ?? null,
          classSize: ranking?.classSize ?? null,
        };
      }),
    };
  }

  // ==================== LEADERBOARD (G1-15, G1-16) ====================

  /**
   * Điểm TB toàn trường ở Tổng quan quản trị. Bằng `summary.averageScore` của bảng xếp hạng khi
   * chọn tất cả cơ sở: cùng nhóm học sinh, cùng công thức, nhưng không phải dựng cả bảng.
   */
  async schoolAverage10(): Promise<number> {
    const studentIds = await this.userModel
      .distinct('_id', LEADERBOARD_STUDENTS)
      .exec();
    return groupAverage10(
      await this.gradeModel
        .aggregate<{ score: number; maxScore: number }>([
          { $match: { studentId: { $in: studentIds } } },
          {
            $group: {
              _id: '$studentId',
              score: { $sum: '$score' },
              maxScore: { $sum: '$maxScore' },
            },
          },
        ])
        .exec(),
    );
  }

  private emptyLeaderboard(): LeaderboardResponse {
    return {
      score: [],
      attendance: [],
      summary: {
        totalStudents: 0,
        scoreStudents: 0,
        attendanceStudents: 0,
        averageScore: 0,
        averageAttendanceRate: 0,
      },
    };
  }

  /**
   * Tính bảng xếp hạng đầy đủ (chưa cắt limit) bằng vài truy vấn gộp,
   * thay cho 2 truy vấn mỗi học sinh như trước.
   * - studentIds: giới hạn theo danh sách (lớp); null thì lấy HS đang hoạt động theo chi nhánh.
   * - gradeClassIds: chỉ tính điểm ở các lớp này (bảng của GV).
   * Chỉ xếp hạng HS đã có dữ liệu (LRN-10): bảng điểm cần ít nhất 1 bài đã chấm, bảng chuyên
   * cần cần ít nhất 1 buổi được tính (không tính buổi đã huỷ). Điểm 0 thật vẫn có hạng.
   */
  private async computeLeaderboard(
    studentIds: Types.ObjectId[] | null,
    branchId?: string,
    gradeClassIds?: Types.ObjectId[],
  ): Promise<LeaderboardResponse> {
    const studentFilter: Record<string, unknown> = studentIds
      ? { _id: { $in: studentIds }, status: 'active' }
      : {
          ...LEADERBOARD_STUDENTS,
          ...(branchId ? { branchId } : {}),
        };
    const students = await this.userModel
      .find(studentFilter)
      .select('name studentCode avatarUrl createdAt')
      .lean<
        Array<{
          _id: Types.ObjectId;
          name: string;
          studentCode?: string;
          avatarUrl?: string;
          createdAt?: Date;
        }>
      >()
      .exec();
    if (students.length === 0) return this.emptyLeaderboard();

    const ids = students.map((s) => s._id);
    const cancelledSessions = await this.sessionModel
      .distinct('_id', { status: SessionStatus.Cancelled })
      .exec();
    const [grades, attendance] = await Promise.all([
      this.gradeModel
        .find({
          studentId: { $in: ids },
          ...(gradeClassIds ? { classId: { $in: gradeClassIds } } : {}),
        })
        .select('studentId classId score maxScore')
        .lean<
          Array<{
            studentId: Types.ObjectId;
            classId?: Types.ObjectId;
            score: number;
            maxScore: number;
          }>
        >()
        .exec(),
      this.attendanceModel
        .aggregate<{ _id: Types.ObjectId; total: number; present: number }>([
          {
            $match: {
              studentId: { $in: ids },
              sessionId: { $nin: cancelledSessions },
            },
          },
          {
            $group: {
              _id: '$studentId',
              total: { $sum: 1 },
              // Số buổi đi học = có mặt + đi muộn (cùng công thức với /attendance/statistics).
              present: {
                $sum: {
                  $cond: [{ $in: ['$status', ['present', 'late']] }, 1, 0],
                },
              },
            },
          },
        ])
        .exec(),
    ]);

    const classIdSet = new Set(
      grades.map((g) => toIdString(g.classId)).filter((s): s is string => !!s),
    );
    const classes = classIdSet.size
      ? await this.classModel
          .find({ _id: { $in: [...classIdSet].map((id) => new Types.ObjectId(id)) } })
          .select('name')
          .lean<Array<{ _id: Types.ObjectId; name?: string }>>()
          .exec()
      : [];
    const className = new Map(classes.map((c) => [c._id.toString(), c.name]));

    const gradesBy = new Map<string, typeof grades>();
    for (const g of grades) {
      const key = g.studentId.toString();
      const list = gradesBy.get(key) ?? [];
      list.push(g);
      gradesBy.set(key, list);
    }
    const attendanceBy = new Map(attendance.map((a) => [a._id.toString(), a]));

    // ===== TOP ĐIỂM =====
    const graded: Array<{ score: number; maxScore: number }> = [];
    const rankScores = new Map<string, number>();
    const allScores: ScoreLeaderboardItem[] = students.map((student) => {
      const list = gradesBy.get(student._id.toString()) ?? [];
      const total = list.reduce((sum, g) => sum + g.score, 0);
      const max = list.reduce((sum, g) => sum + g.maxScore, 0);
      rankScores.set(student._id.toString(), this.rankScore(total, max));
      if (list.length > 0) graded.push({ score: total, maxScore: max });
      const names = [
        ...new Set(
          list
            .map((g) => className.get(toIdString(g.classId) ?? ''))
            .filter(Boolean),
        ),
      ];
      return {
        rank: 0,
        studentId: student._id.toString(),
        studentName: student.name,
        studentCode: student.studentCode,
        avatarUrl: student.avatarUrl,
        averageScore: gradeAverage(total, max).average10 ?? 0,
        totalGrades: list.length,
        className: names.join(', ') || undefined,
      };
    });
    const score = allScores.filter((item) => item.totalGrades > 0);
    const rankOf = (item: ScoreLeaderboardItem) =>
      rankScores.get(item.studentId) ?? 0;
    score.sort((a, b) => rankOf(b) - rankOf(a));
    assignRanks(score, rankOf);

    // ===== CHUYÊN CẦN =====
    let totalAttendanceRate = 0;
    let studentsWithAttendance = 0;
    const now = Date.now();
    const allAttendance: AttendanceLeaderboardItem[] = students.map(
      (student) => {
        const a = attendanceBy.get(student._id.toString());
        const totalSessions = a?.total ?? 0;
        const presentCount = a?.present ?? 0;
        const attendanceRate =
          totalSessions > 0
            ? Math.round((presentCount / totalSessions) * 100)
            : 0;
        if (totalSessions > 0) {
          totalAttendanceRate += attendanceRate;
          studentsWithAttendance++;
        }
        const createdAt = student.createdAt
          ? new Date(student.createdAt).getTime()
          : now;
        return {
          rank: 0,
          studentId: student._id.toString(),
          studentName: student.name,
          studentCode: student.studentCode,
          avatarUrl: student.avatarUrl,
          attendanceRate,
          presentCount,
          totalSessions,
          daysEnrolled: Math.max(
            Math.floor((now - createdAt) / (1000 * 60 * 60 * 24)),
            0,
          ),
        };
      },
    );
    const attendanceRows = allAttendance.filter(
      (item) => item.totalSessions > 0,
    );
    // Cùng tỉ lệ thì cùng hạng; ngày vào học chỉ quyết định ai đứng dòng trên.
    attendanceRows.sort((a, b) =>
      b.attendanceRate !== a.attendanceRate
        ? b.attendanceRate - a.attendanceRate
        : b.daysEnrolled - a.daysEnrolled,
    );
    assignRanks(attendanceRows, (item) => item.attendanceRate);

    return {
      score,
      attendance: attendanceRows,
      summary: {
        totalStudents: new Set(
          [...score, ...attendanceRows].map((item) => item.studentId),
        ).size,
        scoreStudents: score.length,
        attendanceStudents: attendanceRows.length,
        averageScore: groupAverage10(graded),
        averageAttendanceRate:
          studentsWithAttendance > 0
            ? Math.round(totalAttendanceRate / studentsWithAttendance)
            : 0,
      },
    };
  }

  /**
   * Cắt bảng theo người xem. Admin/GV: tối đa limit, đủ trường.
   * HS/PH (phương án B): tối đa 20 dòng, chỉ hạng, tên, điểm TB / tỉ lệ chuyên cần, cờ isMe.
   */
  private async shapeLeaderboard(
    actor: Actor,
    board: LeaderboardResponse,
    limit: number,
  ): Promise<LeaderboardResponse | PublicLeaderboardResponse> {
    const own = await this.viewerStudentIds(actor);
    if (!own) {
      return {
        score: board.score.slice(0, limit),
        attendance: board.attendance.slice(0, limit),
        summary: board.summary,
      };
    }
    const n = Math.min(limit, PUBLIC_LEADERBOARD_LIMIT);
    return {
      score: board.score.slice(0, n).map((r) => ({
        rank: r.rank,
        studentName: r.studentName,
        averageScore: r.averageScore,
        isMe: own.has(r.studentId),
      })),
      attendance: board.attendance.slice(0, n).map((r) => ({
        rank: r.rank,
        studentName: r.studentName,
        attendanceRate: r.attendanceRate,
        isMe: own.has(r.studentId),
      })),
      summary: board.summary,
    };
  }

  /**
   * GET /grades/leaderboard.
   * - Có classId: phải là thành viên lớp (404 nếu không).
   * - Không có: theo chi nhánh. Admin chọn được chi nhánh; người khác luôn là chi nhánh
   *   của mình (gửi chi nhánh khác => 403). Chưa gắn chi nhánh thì trả bảng rỗng.
   */
  async getLeaderboard(
    actor: Actor,
    query: LeaderboardQueryDto,
  ): Promise<LeaderboardResponse | PublicLeaderboardResponse> {
    const limit = clampLeaderboardLimit(query.limit);
    let studentIds: Types.ObjectId[] | null = null;
    let branchId: string | undefined;

    if (query.classId) {
      if (!isObjectIdString(query.classId)) this.notFound();
      const cls = await this.authz.assertClassMember(actor, query.classId);
      studentIds = [
        ...new Set(
          (cls.studentIds ?? [])
            .map((s) => toIdString(s))
            .filter((s): s is string => !!s),
        ),
      ].map((id) => new Types.ObjectId(id));
    } else {
      if (!this.authz.isAdmin(actor) && !actor.branchId) {
        return this.emptyLeaderboard();
      }
      branchId = this.authz.effectiveBranchId(actor, query.branchId);
    }

    const board = await this.computeLeaderboard(studentIds, branchId);
    return this.shapeLeaderboard(actor, board, limit);
  }

  /**
   * GET /grades/leaderboard/teacher: học sinh các lớp GV đang dạy, điểm chỉ tính ở các lớp đó.
   * classId phải là lớp GV dạy (404 nếu không). branchId bị bỏ qua.
   */
  async getTeacherLeaderboard(
    actor: Actor,
    query: LeaderboardQueryDto,
  ): Promise<LeaderboardResponse> {
    const taught = [...(await this.authz.getTaughtClassIds(actor))];
    let classIds = taught;
    if (query.classId) {
      const wanted = isObjectIdString(query.classId)
        ? toIdString(query.classId)
        : null;
      if (!wanted || !taught.includes(wanted)) this.notFound();
      classIds = [wanted];
    }
    if (classIds.length === 0) return this.emptyLeaderboard();

    const classOids = classIds.map((id) => new Types.ObjectId(id));
    const classes = await this.classModel
      .find({ _id: { $in: classOids } })
      .select('studentIds')
      .lean<Array<{ studentIds?: unknown[] }>>()
      .exec();
    const studentIds = [
      ...new Set(
        classes
          .flatMap((c) => c.studentIds ?? [])
          .map((s) => toIdString(s))
          .filter((s): s is string => !!s),
      ),
    ].map((id) => new Types.ObjectId(id));
    if (studentIds.length === 0) return this.emptyLeaderboard();

    const board = await this.computeLeaderboard(studentIds, undefined, classOids);
    const limit = clampLeaderboardLimit(query.limit);
    return {
      score: board.score.slice(0, limit),
      attendance: board.attendance.slice(0, limit),
      summary: board.summary,
    };
  }

  /**
   * Thứ hạng của học sinh đang đăng nhập trong chi nhánh của mình; chưa có dữ liệu thì null.
   * Tính trên toàn bộ bảng (không bị cắt 100 dòng như trước).
   */
  async getStudentOverallRank(actor: Actor): Promise<{
    scoreRank: number | null;
    attendanceRank: number | null;
    totalStudents: number;
    scoreStudents: number;
    attendanceStudents: number;
  }> {
    if (!actor.branchId) {
      return {
        scoreRank: null,
        attendanceRank: null,
        totalStudents: 0,
        scoreStudents: 0,
        attendanceStudents: 0,
      };
    }
    const board = await this.computeLeaderboard(null, actor.branchId);
    const scoreItem = board.score.find((item) => item.studentId === actor.id);
    const attendanceItem = board.attendance.find(
      (item) => item.studentId === actor.id,
    );
    return {
      scoreRank: scoreItem?.rank || null,
      attendanceRank: attendanceItem?.rank || null,
      totalStudents: board.summary.totalStudents,
      scoreStudents: board.summary.scoreStudents,
      attendanceStudents: board.summary.attendanceStudents,
    };
  }
}
