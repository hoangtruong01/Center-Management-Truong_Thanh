import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { Feedback, FeedbackDocument } from './schemas/feedback.schema';
import {
  EvaluationPeriod,
  EvaluationPeriodDocument,
} from './schemas/evaluation-period.schema';
import { CreateFeedbackDto } from './dto/create-feedback.dto';
import {
  CreateEvaluationPeriodDto,
  UpdateEvaluationPeriodDto,
} from './dto/evaluation-period.dto';
import { UserRole } from '../common/enums/role.enum';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  isObjectIdString,
  sameId,
  toIdString,
} from '../common/authz';

/** Mã lỗi cố định để app không dựa vào câu chữ. */
export const FEEDBACK_ERROR = {
  /** HS gửi đánh giá không kèm đợt. 400 */
  PERIOD_REQUIRED: 'FEEDBACK_PERIOD_REQUIRED',
  /** Đợt chưa mở / đã đóng. 400 */
  PERIOD_NOT_OPEN: 'FEEDBACK_PERIOD_NOT_OPEN',
  /** Lớp không thuộc phạm vi đợt. 400 */
  CLASS_NOT_IN_PERIOD: 'FEEDBACK_CLASS_NOT_IN_PERIOD',
  /** HS học nhiều lớp của GV này, phải chọn lớp. 400 */
  CLASS_REQUIRED: 'FEEDBACK_CLASS_REQUIRED',
  /** Đã đánh giá GV này ở lớp này trong đợt này. 400 */
  ALREADY_SUBMITTED: 'FEEDBACK_ALREADY_SUBMITTED',
  /** Ngày kết thúc trước ngày bắt đầu. 400 */
  PERIOD_INVALID_RANGE: 'FEEDBACK_PERIOD_INVALID_RANGE',
  /** Tham số lọc sai định dạng. 400 */
  INVALID_FILTER: 'FEEDBACK_INVALID_FILTER',
} as const;

/**
 * Số đánh giá tối thiểu thì GV mới thấy nhận xét và các con số (trung bình, số lượt tốt) của
 * 1 nhóm (lớp + đợt) hoặc của toàn bộ (G5b-8). Dưới ngưỡng thì 1–2 lượt dễ đoán ra người chấm.
 */
export const MIN_FEEDBACKS_FOR_COMMENTS = 3;

type Criteria = {
  teachingQuality: number;
  communication: number;
  punctuality: number;
  materialPreparation: number;
  studentInteraction: number;
};
const CRITERIA_KEYS: (keyof Criteria)[] = [
  'teachingQuality',
  'communication',
  'punctuality',
  'materialPreparation',
  'studentInteraction',
];

type PeriodLite = {
  _id: Types.ObjectId;
  name: string;
  description?: string;
  startDate: Date;
  endDate: Date;
  status: string;
  branchId?: unknown;
  classIds?: unknown[];
  teacherIds?: unknown[];
};

type ClassForEval = {
  _id: Types.ObjectId;
  name: string;
  teacherId?: unknown;
  branchId?: unknown;
  status?: string;
};

type FeedbackLite = {
  rating: number;
  criteria?: Partial<Criteria>;
  comment?: string;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

@Injectable()
export class FeedbackService {
  private readonly logger = new Logger(FeedbackService.name);

  constructor(
    @InjectModel(Feedback.name)
    private readonly model: Model<FeedbackDocument>,
    @InjectModel(EvaluationPeriod.name)
    private readonly evaluationPeriodModel: Model<EvaluationPeriodDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classModel: Model<ClassDocument>,
    private readonly authz: AccessPolicyService,
  ) {}

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  private fail(code: string, message: string): never {
    throw new BadRequestException({ statusCode: 400, code, message });
  }

  /** Tham số lọc tuỳ chọn: rỗng => undefined, sai định dạng => 400. */
  private optId(
    value: string | undefined,
    field: string,
  ): Types.ObjectId | undefined {
    if (value === undefined || value === '' || value === 'ALL')
      return undefined;
    if (!isObjectIdString(value)) {
      this.fail(FEEDBACK_ERROR.INVALID_FILTER, `Tham số ${field} không hợp lệ`);
    }
    return new Types.ObjectId(value);
  }

  // ==================== PHẠM VI ĐỢT ĐÁNH GIÁ ====================

  private isPeriodOpen(p: PeriodLite, now = new Date()): boolean {
    return p.status === 'active' && now >= p.startDate && now <= p.endDate;
  }

  /**
   * Đợt áp dụng cho lớp khi: (có danh sách lớp thì lớp phải nằm trong đó, không thì cùng cơ sở
   * hoặc đợt áp dụng mọi cơ sở) và (có danh sách GV thì GV của lớp phải nằm trong đó).
   */
  private periodCoversClass(p: PeriodLite, cls: ClassForEval): boolean {
    const classIds = p.classIds ?? [];
    const inScope =
      classIds.length > 0
        ? classIds.some((id) => sameId(id, cls._id))
        : !p.branchId || sameId(p.branchId, cls.branchId);
    if (!inScope) return false;
    const teacherIds = p.teacherIds ?? [];
    return (
      teacherIds.length === 0 ||
      teacherIds.some((id) => sameId(id, cls.teacherId))
    );
  }

  /** Lớp đang hoạt động mà HS đang học (nhận cả id dạng chuỗi cũ, G5b-9). */
  private async studentActiveClasses(actor: Actor): Promise<ClassForEval[]> {
    const ids = [...(await this.authz.getEnrolledClassIds(actor.id))];
    if (ids.length === 0) return [];
    return this.classModel
      .find(
        {
          _id: { $in: ids.map((id) => new Types.ObjectId(id)) },
          status: 'active',
        },
        { name: 1, teacherId: 1, branchId: 1, status: 1 },
      )
      .lean<ClassForEval[]>()
      .exec();
  }

  private async openPeriods(): Promise<PeriodLite[]> {
    const now = new Date();
    return this.evaluationPeriodModel
      .find({
        status: 'active',
        startDate: { $lte: now },
        endDate: { $gte: now },
      })
      .lean<PeriodLite[]>()
      .exec();
  }

  /**
   * Tên cơ sở của các đợt. Không populate branchId trước khi so phạm vi: cơ sở đã bị xoá sẽ
   * populate ra null và đợt bị hiểu nhầm là áp dụng mọi cơ sở.
   */
  private async branchNames(
    periods: PeriodLite[],
  ): Promise<Map<string, string>> {
    const ids = [
      ...new Set(
        periods
          .map((p) => toIdString(p.branchId))
          .filter((x): x is string => !!x),
      ),
    ];
    if (ids.length === 0) return new Map();
    const rows = await this.evaluationPeriodModel.db
      .collection('branches')
      .find(
        { _id: { $in: ids.map((id) => new Types.ObjectId(id)) } },
        { projection: { name: 1 } },
      )
      .toArray();
    return new Map(rows.map((b) => [b._id.toString(), String(b.name ?? '')]));
  }

  // ==================== GỬI ĐÁNH GIÁ ====================

  /**
   * G5b-6, G5b-V1, G5b-9: HS chỉ đánh giá GV đang dạy lớp mình, đúng lớp đó, trong đợt đang mở
   * có áp dụng cho lớp, mỗi (GV, lớp, đợt) một lần.
   */
  async create(actor: Actor, dto: CreateFeedbackDto) {
    let classId = dto.classId;
    if (actor.role === UserRole.Student) {
      classId = await this.assertStudentCanSubmit(actor, dto);
    }

    try {
      const doc = await this.model.create({
        teacherId: new Types.ObjectId(dto.teacherId),
        studentId: new Types.ObjectId(actor.id),
        classId: classId ? new Types.ObjectId(classId) : undefined,
        evaluationPeriodId: dto.evaluationPeriodId
          ? new Types.ObjectId(dto.evaluationPeriodId)
          : undefined,
        rating: dto.rating,
        criteria: dto.criteria,
        comment: dto.comment,
        anonymous: dto.anonymous ?? true,
        status: dto.status || 'submitted',
        submittedAt:
          (dto.status || 'submitted') === 'submitted' ? new Date() : undefined,
      });
      return doc;
    } catch (err) {
      if ((err as { code?: number })?.code === 11000) {
        this.fail(
          FEEDBACK_ERROR.ALREADY_SUBMITTED,
          'Bạn đã đánh giá giáo viên này rồi',
        );
      }
      throw err;
    }
  }

  /** Trả classId hợp lệ (tự chọn nếu HS không gửi và chỉ có 1 lớp phù hợp). */
  private async assertStudentCanSubmit(
    actor: Actor,
    dto: CreateFeedbackDto,
  ): Promise<string> {
    if (!dto.evaluationPeriodId) {
      this.fail(FEEDBACK_ERROR.PERIOD_REQUIRED, 'Vui lòng chọn đợt đánh giá');
    }
    const period = await this.evaluationPeriodModel
      .findById(dto.evaluationPeriodId)
      .lean<PeriodLite>()
      .exec();
    if (!period) this.notFound();
    if (!this.isPeriodOpen(period)) {
      this.fail(
        FEEDBACK_ERROR.PERIOD_NOT_OPEN,
        'Đợt đánh giá đã kết thúc hoặc chưa mở',
      );
    }

    const candidates = (await this.studentActiveClasses(actor)).filter((c) =>
      sameId(c.teacherId, dto.teacherId),
    );
    let cls: ClassForEval | undefined;
    if (dto.classId) {
      cls = candidates.find((c) => sameId(c._id, dto.classId));
      // Không học lớp đó, hoặc GV gửi lên không dạy lớp đó => coi như không tồn tại.
      if (!cls) this.notFound();
    } else {
      const inPeriod = candidates.filter((c) =>
        this.periodCoversClass(period, c),
      );
      if (inPeriod.length === 0) this.notFound();
      if (inPeriod.length > 1) {
        this.fail(
          FEEDBACK_ERROR.CLASS_REQUIRED,
          'Vui lòng chọn lớp cần đánh giá',
        );
      }
      cls = inPeriod[0];
    }
    if (!this.periodCoversClass(period, cls)) {
      this.fail(
        FEEDBACK_ERROR.CLASS_NOT_IN_PERIOD,
        'Lớp này không nằm trong đợt đánh giá',
      );
    }

    const existed = await this.model.exists({
      studentId: new Types.ObjectId(actor.id),
      teacherId: new Types.ObjectId(dto.teacherId),
      classId: cls._id,
      evaluationPeriodId: period._id,
      status: 'submitted',
    });
    if (existed) {
      this.fail(
        FEEDBACK_ERROR.ALREADY_SUBMITTED,
        'Bạn đã đánh giá giáo viên này rồi',
      );
    }
    return cls._id.toString();
  }

  /** Danh sách GV cần đánh giá trong các đợt đang mở áp dụng cho lớp của HS. */
  async getPendingEvaluations(actor: Actor) {
    const classes = await this.classModel
      .find(
        {
          _id: {
            $in: [...(await this.authz.getEnrolledClassIds(actor.id))].map(
              (id) => new Types.ObjectId(id),
            ),
          },
          status: 'active',
        },
        { name: 1, teacherId: 1, branchId: 1 },
      )
      // Không trả email GV (G5b-7).
      .populate('teacherId', 'name avatar')
      .lean<
        (ClassForEval & { teacherId?: { _id: Types.ObjectId; name: string } })[]
      >()
      .exec();
    if (classes.length === 0)
      return { activePeriods: [], pendingEvaluations: [] };

    // So phạm vi bằng id GV (đã populate) cho đúng với lớp chưa populate.
    const asLite = (c: (typeof classes)[number]): ClassForEval => ({
      ...c,
      teacherId: c.teacherId?._id ?? c.teacherId,
    });

    const periods = await this.openPeriods();
    const names = await this.branchNames(periods);
    const activePeriods: {
      _id: Types.ObjectId;
      name: string;
      description?: string;
      startDate: Date;
      endDate: Date;
      branchName?: string;
    }[] = [];
    const pendingEvaluations: {
      classId: Types.ObjectId;
      className: string;
      teacher: unknown;
      evaluated: boolean;
      periodId: Types.ObjectId;
      periodName: string;
    }[] = [];

    for (const period of periods) {
      const periodClasses = classes.filter(
        (c) => c.teacherId && this.periodCoversClass(period, asLite(c)),
      );
      if (periodClasses.length === 0) continue;
      activePeriods.push({
        _id: period._id,
        name: period.name,
        description: period.description,
        startDate: period.startDate,
        endDate: period.endDate,
        branchName: names.get(toIdString(period.branchId) ?? ''),
      });

      const submitted = await this.model
        .find(
          {
            studentId: new Types.ObjectId(actor.id),
            evaluationPeriodId: period._id,
            status: 'submitted',
          },
          { teacherId: 1, classId: 1 },
        )
        .lean()
        .exec();
      const done = new Set(
        submitted.map(
          (f) => `${toIdString(f.teacherId)}-${toIdString(f.classId)}`,
        ),
      );

      for (const c of periodClasses) {
        const key = `${toIdString(c.teacherId?._id)}-${c._id.toString()}`;
        if (done.has(key)) continue;
        pendingEvaluations.push({
          classId: c._id,
          className: c.name,
          teacher: c.teacherId,
          evaluated: false,
          periodId: period._id,
          periodName: period.name,
        });
      }
    }
    return { activePeriods, pendingEvaluations };
  }

  // ==================== GV XEM ĐÁNH GIÁ CỦA MÌNH ====================

  /**
   * G5b-8, G5b-V2, quyết định (c): GV chỉ thấy tổng hợp theo lớp (+ đợt).
   * Nhận xét chỉ hiện khi nhóm có từ MIN_FEEDBACKS_FOR_COMMENTS lượt; không trả _id, createdAt,
   * điểm từng lượt; nhận xét được sắp theo chữ cái để không lộ thứ tự gửi.
   */
  async getMyRatings(actor: Actor) {
    const rows = await this.model
      .find(
        { teacherId: new Types.ObjectId(actor.id), status: 'submitted' },
        {
          rating: 1,
          criteria: 1,
          comment: 1,
          classId: 1,
          evaluationPeriodId: 1,
        },
      )
      .populate('classId', 'name')
      .populate('evaluationPeriodId', 'name')
      .lean<
        (FeedbackLite & {
          classId?: { _id: Types.ObjectId; name?: string } | null;
          evaluationPeriodId?: { _id: Types.ObjectId; name?: string } | null;
        })[]
      >()
      .exec();

    const groups = new Map<
      string,
      { className?: string; periodName?: string; items: FeedbackLite[] }
    >();
    for (const f of rows) {
      const key = `${toIdString(f.classId?._id) ?? '-'}|${toIdString(f.evaluationPeriodId?._id) ?? '-'}`;
      let g = groups.get(key);
      if (!g) {
        g = {
          className: f.classId?.name,
          periodName: f.evaluationPeriodId?.name,
          items: [],
        };
        groups.set(key, g);
      }
      g.items.push(f);
    }

    const classes = [...groups.values()]
      .map((g) => {
        const visible = g.items.length >= MIN_FEEDBACKS_FOR_COMMENTS;
        const comments = visible
          ? g.items
              .map((f) => f.comment?.trim())
              .filter((c): c is string => !!c)
              .sort((a, b) => a.localeCompare(b, 'vi'))
          : [];
        return {
          className: g.className,
          periodName: g.periodName,
          totalFeedbacks: g.items.length,
          ...(visible
            ? this.calculateAverageRatings(g.items)
            : { averageRating: null, averageCriteria: null }),
          statsHidden: !visible,
          comments,
          commentsHidden: !visible,
        };
      })
      .sort(
        (a, b) =>
          (a.periodName ?? '').localeCompare(b.periodName ?? '', 'vi') ||
          (a.className ?? '').localeCompare(b.className ?? '', 'vi'),
      );

    const overallVisible = rows.length >= MIN_FEEDBACKS_FOR_COMMENTS;
    return {
      stats: overallVisible
        ? this.calculateAverageRatings(rows)
        : { averageRating: null, averageCriteria: null },
      statsHidden: !overallVisible,
      totalFeedbacks: rows.length,
      goodRatings: overallVisible
        ? rows.filter((f) => f.rating >= 4).length
        : null,
      minFeedbacksForComments: MIN_FEEDBACKS_FOR_COMMENTS,
      classes,
      // Giữ cho app cũ: chỉ còn nhận xét của nhóm đủ ngưỡng, không có rating/_id/createdAt.
      feedbacks: classes.flatMap((c) =>
        c.comments.map((comment) => ({
          comment,
          className: c.className,
          periodName: c.periodName,
        })),
      ),
    };
  }

  private calculateAverageRatings(feedbacks: FeedbackLite[]): {
    averageRating: number;
    averageCriteria: Criteria | null;
  } {
    if (feedbacks.length === 0)
      return { averageRating: 0, averageCriteria: null };
    const averageRating = round1(
      feedbacks.reduce((sum, f) => sum + f.rating, 0) / feedbacks.length,
    );
    const withCriteria = feedbacks.filter((f) => f.criteria);
    if (withCriteria.length === 0)
      return { averageRating, averageCriteria: null };
    const averageCriteria = {} as Criteria;
    for (const k of CRITERIA_KEYS) {
      averageCriteria[k] = round1(
        withCriteria.reduce((sum, f) => sum + (f.criteria?.[k] || 0), 0) /
          withCriteria.length,
      );
    }
    return { averageRating, averageCriteria };
  }

  // ==================== ADMIN ====================

  private async classIdsInBranch(branchId: Types.ObjectId) {
    const rows = await this.classModel
      .find({ branchId }, { _id: 1 })
      .lean()
      .exec();
    return rows.map((c) => c._id);
  }

  /** Admin: xem chi tiết feedback (bao gồm tên học sinh). */
  async listAll(filters: {
    teacherId?: string;
    periodId?: string;
    branchId?: string;
    classId?: string;
  }) {
    const query: FilterQuery<FeedbackDocument> = {};
    const teacherId = this.optId(filters.teacherId, 'teacherId');
    const periodId = this.optId(filters.periodId, 'periodId');
    const classId = this.optId(filters.classId, 'classId');
    const branchId = this.optId(filters.branchId, 'branchId');
    if (teacherId) query.teacherId = teacherId;
    if (periodId) query.evaluationPeriodId = periodId;
    if (classId) query.classId = classId;
    else if (branchId)
      query.classId = { $in: await this.classIdsInBranch(branchId) };

    return this.model
      .find(query)
      .populate('teacherId', 'name email avatar')
      .populate('studentId', 'name email avatar')
      .populate('classId', 'name branchId')
      .populate('evaluationPeriodId', 'name branchId')
      .sort({ createdAt: -1 })
      .exec();
  }

  /** Admin: thống kê tổng hợp theo GV. */
  async getStatistics(filters: { periodId?: string; branchId?: string }) {
    const matchStage: FilterQuery<FeedbackDocument> = { status: 'submitted' };
    const periodId = this.optId(filters.periodId, 'periodId');
    const branchId = this.optId(filters.branchId, 'branchId');
    if (periodId) matchStage.evaluationPeriodId = periodId;
    if (branchId)
      matchStage.classId = { $in: await this.classIdsInBranch(branchId) };

    return this.model.aggregate([
      { $match: matchStage },
      {
        $group: {
          _id: '$teacherId',
          averageRating: { $avg: '$rating' },
          totalFeedbacks: { $sum: 1 },
          avgTeachingQuality: { $avg: '$criteria.teachingQuality' },
          avgCommunication: { $avg: '$criteria.communication' },
          avgPunctuality: { $avg: '$criteria.punctuality' },
          avgMaterialPreparation: { $avg: '$criteria.materialPreparation' },
          avgStudentInteraction: { $avg: '$criteria.studentInteraction' },
        },
      },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'teacher',
          pipeline: [{ $project: { name: 1, email: 1, avatar: 1 } }],
        },
      },
      { $unwind: '$teacher' },
      {
        $project: {
          teacherId: '$_id',
          teacherName: '$teacher.name',
          teacherEmail: '$teacher.email',
          teacherAvatar: '$teacher.avatar',
          averageRating: { $round: ['$averageRating', 1] },
          totalFeedbacks: 1,
          avgTeachingQuality: { $round: ['$avgTeachingQuality', 1] },
          avgCommunication: { $round: ['$avgCommunication', 1] },
          avgPunctuality: { $round: ['$avgPunctuality', 1] },
          avgMaterialPreparation: { $round: ['$avgMaterialPreparation', 1] },
          avgStudentInteraction: { $round: ['$avgStudentInteraction', 1] },
        },
      },
      { $sort: { averageRating: -1 } },
    ]);
  }

  /**
   * Admin: thống kê theo lớp, chỉ các lớp nằm trong đợt đánh giá.
   * G5b-V1: chỉ tính đánh giá dành cho GV đang dạy lớp đó.
   */
  async getStatisticsByClass(filters: {
    periodId?: string;
    branchId?: string;
  }) {
    const periodId = this.optId(filters.periodId, 'periodId');
    const branchId = this.optId(filters.branchId, 'branchId');

    const periodQuery: FilterQuery<EvaluationPeriodDocument> = {};
    if (periodId) {
      periodQuery._id = periodId;
    } else if (branchId) {
      periodQuery.$or = [
        { branchId },
        { branchId: { $exists: false } },
        { branchId: null },
      ];
    }
    const periods = await this.evaluationPeriodModel
      .find(periodQuery, { classIds: 1, branchId: 1 })
      .lean()
      .exec();
    if (periods.length === 0) return [];

    const classQuery: FilterQuery<ClassDocument> = { status: 'active' };
    if (branchId) classQuery.branchId = branchId;

    // Có đợt áp dụng "tất cả lớp" thì lấy mọi lớp; không thì hợp các classIds.
    const allClasses = periods.some(
      (p) => !p.classIds || p.classIds.length === 0,
    );
    if (!allClasses) {
      const ids = new Set<string>();
      periods.forEach((p) =>
        p.classIds.forEach((id) => ids.add(id.toString())),
      );
      if (ids.size === 0) return [];
      classQuery._id = { $in: [...ids].map((id) => new Types.ObjectId(id)) };
    }

    const classes = await this.classModel
      .find(classQuery)
      .populate('teacherId', 'name email avatar')
      .populate('branchId', 'name')
      .lean()
      .exec();

    const feedbackQuery: FilterQuery<FeedbackDocument> = {
      status: 'submitted',
    };
    if (periodId) feedbackQuery.evaluationPeriodId = periodId;

    type Populated = {
      _id?: Types.ObjectId;
      name?: string;
      avatar?: string;
    } | null;
    return Promise.all(
      classes.map(async (cls) => {
        const teacher = cls.teacherId as unknown as Populated;
        const branch = cls.branchId as unknown as Populated;
        const classFeedbacks = teacher?._id
          ? await this.model
              .find({
                ...feedbackQuery,
                classId: cls._id,
                teacherId: teacher._id,
              })
              .populate('studentId', 'name email avatar')
              .lean()
              .exec()
          : [];

        const totalStudents = cls.studentIds?.length || 0;
        const totalEvaluated = classFeedbacks.length;
        const avgRating =
          totalEvaluated > 0
            ? classFeedbacks.reduce((sum, f) => sum + f.rating, 0) /
              totalEvaluated
            : 0;

        return {
          classId: cls._id,
          className: cls.name,
          branchId: branch?._id,
          branchName: branch?.name,
          teacherId: teacher?._id,
          teacherName: teacher?.name,
          teacherAvatar: teacher?.avatar,
          totalStudents,
          totalEvaluated,
          evaluationRate:
            totalStudents > 0
              ? Math.round((totalEvaluated / totalStudents) * 100)
              : 0,
          averageRating: round1(avgRating),
          feedbacks: classFeedbacks.map((f) => {
            const student = f.studentId as unknown as Populated;
            return {
              _id: f._id,
              rating: f.rating,
              criteria: f.criteria,
              comment: f.comment,
              studentId: student?._id,
              studentName: student?.name,
              createdAt: (f as { createdAt?: Date }).createdAt,
            };
          }),
        };
      }),
    );
  }

  // ==================== ĐỢT ĐÁNH GIÁ ====================

  private assertRange(start?: Date, end?: Date) {
    if (start && end && end.getTime() < start.getTime()) {
      this.fail(
        FEEDBACK_ERROR.PERIOD_INVALID_RANGE,
        'Ngày kết thúc phải sau ngày bắt đầu',
      );
    }
  }

  async createEvaluationPeriod(actor: Actor, dto: CreateEvaluationPeriodDto) {
    this.assertRange(dto.startDate, dto.endDate);
    return this.evaluationPeriodModel.create({
      ...dto,
      branchId: dto.branchId ? new Types.ObjectId(dto.branchId) : undefined,
      classIds: dto.classIds?.map((id) => new Types.ObjectId(id)) || [],
      teacherIds: dto.teacherIds?.map((id) => new Types.ObjectId(id)) || [],
      createdBy: new Types.ObjectId(actor.id),
    });
  }

  /**
   * Admin: mọi đợt (lọc theo cơ sở nếu có).
   * HS (G5b-7): chỉ các đợt áp dụng cho lớp mình, chỉ thông tin cơ bản, không lộ lớp/GV khác.
   */
  async listEvaluationPeriods(
    actor: Actor,
    branchId?: string,
    onlyOpen = false,
  ) {
    if (actor.role === UserRole.Student) {
      return this.periodsForStudent(actor, onlyOpen);
    }
    const query: FilterQuery<EvaluationPeriodDocument> = {};
    const branch = this.optId(branchId, 'branchId');
    if (branch) {
      query.$or = [
        { branchId: branch },
        { branchId: { $exists: false } },
        { branchId: null },
      ];
    }
    if (onlyOpen) {
      const now = new Date();
      Object.assign(query, {
        status: 'active',
        startDate: { $lte: now },
        endDate: { $gte: now },
      });
    }
    return this.evaluationPeriodModel
      .find(query)
      .populate('branchId', 'name')
      .populate('classIds', 'name')
      .populate('teacherIds', 'name email')
      .populate('createdBy', 'name')
      .sort({ createdAt: -1 })
      .exec();
  }

  private async periodsForStudent(actor: Actor, onlyOpen: boolean) {
    const classes = await this.studentActiveClasses(actor);
    if (classes.length === 0) return [];
    const periods = onlyOpen
      ? await this.openPeriods()
      : await this.evaluationPeriodModel
          .find({ status: { $ne: 'draft' } })
          .sort({ createdAt: -1 })
          .lean<PeriodLite[]>()
          .exec();
    const visible = periods.filter((p) =>
      classes.some((c) => this.periodCoversClass(p, c)),
    );
    const names = await this.branchNames(visible);
    return visible.map((p) => ({
      _id: p._id,
      name: p.name,
      description: p.description,
      startDate: p.startDate,
      endDate: p.endDate,
      status: p.status,
      branchName: names.get(toIdString(p.branchId) ?? ''),
    }));
  }

  async getEvaluationPeriod(id: string) {
    if (!isObjectIdString(id)) this.notFound();
    const period = await this.evaluationPeriodModel
      .findById(id)
      .populate('branchId', 'name')
      .populate('classIds', 'name')
      .populate('teacherIds', 'name email')
      .populate('createdBy', 'name')
      .exec();
    if (!period) throw new NotFoundException('Đợt đánh giá không tồn tại');
    return period;
  }

  async updateEvaluationPeriod(id: string, dto: UpdateEvaluationPeriodDto) {
    if (!isObjectIdString(id)) this.notFound();
    const current = await this.evaluationPeriodModel
      .findById(id, { startDate: 1, endDate: 1 })
      .lean()
      .exec();
    if (!current) throw new NotFoundException('Đợt đánh giá không tồn tại');
    this.assertRange(
      dto.startDate ?? current.startDate,
      dto.endDate ?? current.endDate,
    );

    const data: Record<string, unknown> = { ...dto };
    // Giữ hành vi cũ mà app đang dựa vào: không gửi hoặc gửi "" = áp dụng mọi cơ sở.
    data.branchId = dto.branchId ? new Types.ObjectId(dto.branchId) : null;
    if (dto.classIds)
      data.classIds = dto.classIds.map((x) => new Types.ObjectId(x));
    if (dto.teacherIds)
      data.teacherIds = dto.teacherIds.map((x) => new Types.ObjectId(x));

    const updated = await this.evaluationPeriodModel
      .findByIdAndUpdate(id, data, { new: true })
      .populate('branchId', 'name')
      .populate('classIds', 'name')
      .populate('teacherIds', 'name email')
      .populate('createdBy', 'name')
      .exec();
    if (!updated) throw new NotFoundException('Đợt đánh giá không tồn tại');
    return updated;
  }

  async deleteEvaluationPeriod(id: string) {
    if (!isObjectIdString(id)) this.notFound();
    const result = await this.evaluationPeriodModel.findByIdAndDelete(id);
    if (!result) throw new NotFoundException('Đợt đánh giá không tồn tại');
    // Xoá các đánh giá thuộc đợt này.
    const deletedFeedbacks = await this.model.deleteMany({
      evaluationPeriodId: new Types.ObjectId(id),
    });
    this.logger.log(
      `Xoá đợt đánh giá ${id}: ${deletedFeedbacks.deletedCount} đánh giá`,
    );
    return {
      message: 'Xóa đợt đánh giá thành công',
      deletedFeedbacks: deletedFeedbacks.deletedCount,
    };
  }
}
