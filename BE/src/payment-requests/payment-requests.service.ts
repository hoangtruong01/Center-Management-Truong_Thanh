import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { NOT_ARCHIVED, assertNotArchived } from '../common/archive/archive';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types, UpdateQuery } from 'mongoose';
import {
  ClassPaymentRequest,
  ClassPaymentRequestDocument,
  ClassPaymentRequestStatus,
  FinancialRiskLevel,
} from './schemas/class-payment-request.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestDocument,
  StudentPaymentRequestStatus,
} from './schemas/student-payment-request.schema';
import {
  CreateClassPaymentRequestDto,
  MAX_PAYMENT_AMOUNT,
  MIN_PAYMENT_AMOUNT,
} from './dto/create-class-payment-request.dto';
import { ListClassPaymentRequestsDto } from './dto/list-class-payment-requests.dto';
import { ClassPaymentSummaryDto } from './dto/class-payment-summary.dto';
import { DEFAULT_REJECT_REASON } from './dto/reject-exception.dto';
import { Page, paginate } from '../common/pagination/page-query';
import { searchIn } from '../common/pagination/search';
import { inBranch } from '../utils/branch-id';
import { vnMonthKey } from '../utils/vn-time';
import {
  isOverdueDebt,
  overdueDebtByClassRequest,
  riskWithOverdue,
} from './overdue-debt';
import { User, UserDocument } from '../users/schemas/user.schema';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  idVariants,
  isObjectIdString,
  sameId,
  toIdString,
} from '../common/authz';
import { UserRole } from '../common/enums/role.enum';

/** Khoản HS còn nợ: huỷ được, và là trạng thái duy nhất được chuyển sang PAID. */
const CANCELLABLE_STUDENT_STATUSES = [
  StudentPaymentRequestStatus.PENDING,
  StudentPaymentRequestStatus.OVERDUE,
];

/** Các con số ở đầu trang học phí của admin. */
export interface ClassPaymentSummary {
  requestCount: number;
  totalCollected: number;
  /** Số lượt học sinh chưa trả, không phải số tiền. */
  unpaidCount: number;
  /** Mọi lớp chưa lưu trữ, không theo bộ lọc. */
  classCount: number;
  /** Số khoản thu còn học sinh nợ quá hạn. */
  overdueRequestCount: number;
  overdueAmount: number;
}

/** FIN-03: cùng Idempotency-Key trong khoảng này thì trả lại khoản đã tạo. */
const IDEMPOTENCY_WINDOW_MS = 10 * 60 * 1000;

function isValidPaymentAmount(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_PAYMENT_AMOUNT &&
    value <= MAX_PAYMENT_AMOUNT
  );
}

function duplicatePeriod(periodKey: string): ConflictException {
  return new ConflictException({
    statusCode: 409,
    code: 'PAYMENT_REQUEST_DUPLICATE_PERIOD',
    message: `Lớp đã có khoản thu kỳ "${periodKey}". Huỷ khoản cũ hoặc chọn kỳ khác.`,
  });
}

/** Lỗi E11000 trên index có chứa `field`. */
function isDuplicateKey(error: unknown, field: string): boolean {
  const e = error as {
    code?: number;
    keyPattern?: Record<string, unknown>;
    message?: string;
  };
  if (!e || e.code !== 11000) return false;
  if (e.keyPattern) return field in e.keyPattern;
  return typeof e.message === 'string' && e.message.includes(field);
}

export function alreadyCancelled(): ConflictException {
  return new ConflictException({
    statusCode: 409,
    code: 'PAYMENT_REQUEST_ALREADY_CANCELLED',
    message: 'Khoản thu này đã được huỷ',
  });
}

/** Vì sao khoản thu không duyệt hoặc từ chối ngoại lệ được nữa. */
function whyNotPendingException(
  request: Pick<ClassPaymentRequest, 'status' | 'financialSnapshot'>,
): string {
  const { exceptionApprovedAt, exceptionRejectedAt } =
    request.financialSnapshot ?? {};
  if (request.status === ClassPaymentRequestStatus.CANCELLED) {
    return exceptionRejectedAt
      ? 'Ngoại lệ của khoản thu này đã bị từ chối trước đó. Hãy tải lại danh sách.'
      : 'Khoản thu này đã bị huỷ. Hãy tải lại danh sách.';
  }
  return exceptionApprovedAt
    ? 'Ngoại lệ của khoản thu này đã được duyệt trước đó. Hãy tải lại danh sách.'
    : 'Yêu cầu không ở trạng thái chờ ngoại lệ';
}

function notFound(): never {
  throw new NotFoundException({
    statusCode: 404,
    code: 'NOT_FOUND',
    message: NOT_FOUND_MESSAGE,
  });
}

/** id trên URL sai định dạng: trả 404 như không có, thay vì để Mongoose ném CastError (500). */
function assertRequestId(id: string): void {
  if (!isObjectIdString(id)) notFound();
}

interface FinancialInputs {
  expectedCollectionRate: number;
  estimatedCost: number;
  minProfitTarget: number;
  scholarshipCapPercent: number;
  capExceedPolicy: 'block' | 'request_exception';
  capExceedReason?: string;
}

interface FinancialSnapshot {
  listedRevenue: number;
  scholarshipDiscountTotal: number;
  scholarshipDiscountRatio: number;
  expectedCollectionRate: number;
  estimatedRevenue: number;
  estimatedCost: number;
  minProfitTarget: number;
  projectedProfit: number;
  discountCapAmount: number;
  discountCapPercent: number;
  collectedRevenue: number;
  outstandingAmount: number;
  overdueDebtAmount: number;
  actualCollectionRate: number;
  actualProfit: number;
  riskLevel: FinancialRiskLevel;
  isCapExceeded: boolean;
  capExceedPolicy: 'block' | 'request_exception';
  capExceedReason?: string;
  snapshotAt: Date;
}

@Injectable()
export class PaymentRequestsService {
  private readonly logger = new Logger(PaymentRequestsService.name);

  constructor(
    @InjectModel(ClassPaymentRequest.name)
    private classRequestModel: Model<ClassPaymentRequestDocument>,
    @InjectModel(StudentPaymentRequest.name)
    private studentRequestModel: Model<StudentPaymentRequestDocument>,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(ClassEntity.name) private classModel: Model<ClassDocument>,
    private readonly authz: AccessPolicyService,
  ) {}

  // ==================== ADMIN METHODS ====================

  /**
   * FIN-03: tạo khoản thu của lớp.
   * - Một lớp chỉ có một khoản thu hiệu lực mỗi kỳ (unique classId + activePeriodKey) → 409.
   * - Số tiền nguyên 1.000đ–1 tỷ; lấy class.fee thì fee cũng phải hợp lệ.
   * - Ghi theo một đường: khoản HS trước, bản ghi lớp sau (dính unique); lỗi thì xoá khoản HS
   *   theo classPaymentRequestId, không để lại dữ liệu mồ côi. Không dùng transaction vì
   *   môi trường test/standalone không có replica set.
   * - `idempotencyKey` (header Idempotency-Key): cùng key, cùng admin trong 10 phút thì trả
   *   lại khoản đã tạo.
   */
  async createClassPaymentRequest(
    dto: CreateClassPaymentRequestDto,
    adminId: string,
    idempotencyKey?: string,
  ): Promise<{ classRequest: ClassPaymentRequest; studentCount: number }> {
    const adminObjectId = new Types.ObjectId(String(adminId));
    if (idempotencyKey) {
      const previous = await this.classRequestModel.findOne({
        idempotencyKey,
        createdBy: adminObjectId,
        createdAt: { $gte: new Date(Date.now() - IDEMPOTENCY_WINDOW_MS) },
      });
      if (previous) {
        return { classRequest: previous, studentCount: previous.totalStudents };
      }
    }

    // 1. Validate class
    const classEntity = await this.classModel.findById(dto.classId);
    if (!classEntity) {
      throw new NotFoundException('Không tìm thấy lớp học');
    }
    assertNotArchived('class', classEntity);

    const studentIds = classEntity.studentIds || [];
    // 2. Lấy thông tin học sinh (bỏ tài khoản không còn hoặc đã lưu trữ)
    const students = studentIds.length
      ? await this.userModel.find({ _id: { $in: studentIds }, ...NOT_ARCHIVED })
      : [];
    if (students.length === 0) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'CLASS_HAS_NO_STUDENTS',
        message: 'Lớp học chưa có học sinh nào',
      });
    }

    // 3. Số tiền: lấy class.fee nếu không truyền; fee cũng phải là số nguyên hợp lệ
    const amount: unknown =
      dto.amount ?? (classEntity as unknown as { fee?: unknown }).fee;
    if (!isValidPaymentAmount(amount)) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'CLASS_FEE_INVALID',
        message:
          'Lớp chưa có học phí hợp lệ (số nguyên từ 1.000đ đến 1.000.000.000đ). Vui lòng nhập số tiền.',
      });
    }

    // 4. Kỳ thu: mặc định YYYY-MM theo hạn nộp (giờ VN), không có hạn nộp thì theo ngày tạo
    const periodKey =
      dto.periodKey || vnMonthKey(dto.dueDate ? new Date(dto.dueDate) : new Date());
    const classObjectId = new Types.ObjectId(dto.classId);
    if (
      await this.classRequestModel.exists({
        classId: classObjectId,
        activePeriodKey: periodKey,
      })
    ) {
      throw duplicatePeriod(periodKey);
    }

    const financialInputs = this.getFinancialInputs(dto);

    // 5. Bản ghi lớp (chưa lưu; _id sinh sẵn để gắn vào khoản HS)
    const classRequest = new this.classRequestModel({
      classId: classObjectId,
      title: dto.title,
      description: dto.description,
      amount,
      dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
      createdBy: adminObjectId,
      className: classEntity.name,
      classSubject: classEntity.subject,
      totalStudents: students.length,
      paidCount: 0,
      totalCollected: 0,
      status: ClassPaymentRequestStatus.ACTIVE,
      periodKey,
      activePeriodKey: periodKey,
      idempotencyKey,
    });

    // 5. Tạo StudentPaymentRequest cho từng học sinh
    const studentRequests = students.map((student) => {
      const scholarshipPercent =
        student.hasScholarship && student.scholarshipPercent
          ? student.scholarshipPercent
          : 0;
      const discountAmount = Math.floor((amount * scholarshipPercent) / 100);
      const finalAmount = Math.max(amount - discountAmount, 0);

      return {
        classPaymentRequestId: classRequest._id,
        classId: new Types.ObjectId(dto.classId),
        studentId: student._id,
        studentName: student.name,
        studentCode: student.studentCode,
        className: classEntity.name,
        classSubject: classEntity.subject,
        title: dto.title,
        description: dto.description,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        baseAmount: amount,
        scholarshipPercent,
        scholarshipType: student.scholarshipType,
        discountAmount,
        finalAmount,
        status:
          finalAmount === 0
            ? StudentPaymentRequestStatus.PAID
            : StudentPaymentRequestStatus.PENDING,
        paidAt: finalAmount === 0 ? new Date() : undefined,
      };
    });

    const initialSnapshot = this.buildFinancialSnapshot(
      amount,
      studentRequests,
      financialInputs,
      0,
      0,
    );

    if (
      initialSnapshot.isCapExceeded &&
      financialInputs.capExceedPolicy === 'block'
    ) {
      throw new BadRequestException(
        `Tổng học bổng vượt trần an toàn (${initialSnapshot.discountCapPercent.toFixed(1)}%). Vui lòng điều chỉnh lớp hoặc chuyển sang quy trình ngoại lệ.`,
      );
    }

    classRequest.financialSnapshot = initialSnapshot;
    if (
      initialSnapshot.isCapExceeded &&
      financialInputs.capExceedPolicy === 'request_exception'
    ) {
      classRequest.status = ClassPaymentRequestStatus.PENDING_EXCEPTION;
    }

    // 6. Ghi: khoản HS trước, bản ghi lớp sau. Lỗi ở bước nào cũng dọn khoản HS.
    try {
      await this.studentRequestModel.insertMany(studentRequests);
      await classRequest.save();
    } catch (error) {
      // Dọn lỗi thì vẫn trả lỗi gốc; khoản HS mồ côi không thanh toán được
      // (validateRequestsForPayment đòi có bản ghi lớp).
      try {
        await this.studentRequestModel.deleteMany({
          classPaymentRequestId: classRequest._id,
        });
      } catch (cleanupError) {
        this.logger.error(
          `Không dọn được khoản HS của ${String(classRequest._id)}: ${(cleanupError as Error).message}`,
        );
      }
      if (isDuplicateKey(error, 'activePeriodKey')) {
        throw duplicatePeriod(periodKey);
      }
      throw error;
    }

    // 7. Cập nhật paidCount nếu có miễn phí
    const freeCount = studentRequests.filter(
      (r) => r.status === StudentPaymentRequestStatus.PAID,
    ).length;
    if (freeCount > 0) {
      classRequest.paidCount = freeCount;
      await this.recomputeClassFinancialSnapshot(
        (classRequest._id as Types.ObjectId).toString(),
      );
    }

    return { classRequest, studentCount: studentRequests.length };
  }

  private classRequestFilter(
    classId?: string,
    includeCancelled = false,
  ): FilterQuery<ClassPaymentRequestDocument> {
    const statuses = [
      ClassPaymentRequestStatus.ACTIVE,
      ClassPaymentRequestStatus.PENDING_EXCEPTION,
      ...(includeCancelled ? [ClassPaymentRequestStatus.CANCELLED] : []),
    ];
    return {
      status: { $in: statuses },
      ...(classId ? { classId: new Types.ObjectId(classId) } : {}),
    };
  }

  /** Bộ lọc chung của danh sách theo trang và các con số tổng. Tính cả lớp đã lưu trữ. */
  private async classRequestSearch(
    { classId, branchId, q }: ClassPaymentSummaryDto,
    includeCancelled = false,
  ): Promise<FilterQuery<ClassPaymentRequestDocument>> {
    const classesInBranch = branchId
      ? await this.classModel.distinct('_id', inBranch(branchId)).exec()
      : undefined;
    return {
      $and: [
        this.classRequestFilter(classId, includeCancelled),
        searchIn(q, ['title', 'className', 'classSubject']),
        classesInBranch ? { classId: { $in: classesInBranch } } : {},
      ],
    };
  }

  private classRequestQuery(filter: FilterQuery<ClassPaymentRequestDocument>) {
    return this.classRequestModel
      .find(filter)
      .populate('classId', 'name subject')
      .populate('createdBy', 'name email')
      .populate('cancelledBy', 'name');
  }

  async getClassPaymentRequests(
    classId?: string,
    includeCancelled = false,
  ): Promise<ClassPaymentRequest[]> {
    const requests = await this.classRequestQuery(
      this.classRequestFilter(classId, includeCancelled),
    ).sort({ createdAt: -1 });
    await this.applyLiveOverdue(requests);
    return requests;
  }

  async getClassPaymentRequestPage(
    query: ListClassPaymentRequestsDto,
  ): Promise<Page<ClassPaymentRequest>> {
    const page = await paginate(
      this.classRequestQuery(
        await this.classRequestSearch(query, query.includeCancelled === 'true'),
      ),
      query,
    );
    await this.applyLiveOverdue(page.items);
    return page;
  }

  async getClassPaymentSummary(
    query: ClassPaymentSummaryDto,
  ): Promise<ClassPaymentSummary> {
    const filter = await this.classRequestSearch(query);
    const [[totals], classCount, overdue] = await Promise.all([
      this.classRequestModel
        .aggregate<
          Pick<
            ClassPaymentSummary,
            'requestCount' | 'totalCollected' | 'unpaidCount'
          >
        >([
          { $match: filter },
          {
            $group: {
              _id: null,
              requestCount: { $sum: 1 },
              totalCollected: { $sum: '$totalCollected' },
              totalStudents: { $sum: '$totalStudents' },
              paidCount: { $sum: '$paidCount' },
            },
          },
          {
            $project: {
              _id: 0,
              requestCount: 1,
              totalCollected: 1,
              unpaidCount: { $subtract: ['$totalStudents', '$paidCount'] },
            },
          },
        ])
        .exec(),
      this.classModel.countDocuments(NOT_ARCHIVED).exec(),
      this.classRequestModel
        .distinct('_id', filter)
        .exec()
        .then((ids) => overdueDebtByClassRequest(this.studentRequestModel, ids)),
    ]);
    const debts = [...overdue.values()].filter((amount) => amount > 0);
    return {
      ...(totals ?? { requestCount: 0, totalCollected: 0, unpaidCount: 0 }),
      classCount,
      overdueRequestCount: debts.length,
      overdueAmount: debts.reduce((sum, amount) => sum + amount, 0),
    };
  }

  /** FIN-12: thay số nợ quá hạn đã lưu bằng số tính lúc đọc (chỉ trong bộ nhớ, không ghi DB). */
  private async applyLiveOverdue(
    requests: ClassPaymentRequestDocument[],
  ): Promise<void> {
    const withSnapshot = requests.filter((r) => r.financialSnapshot);
    const overdue = await overdueDebtByClassRequest(
      this.studentRequestModel,
      withSnapshot.map((r) => r._id),
    );
    for (const r of withSnapshot) {
      const snapshot = r.financialSnapshot!;
      snapshot.overdueDebtAmount = overdue.get(String(r._id)) ?? 0;
      snapshot.riskLevel = riskWithOverdue(
        snapshot.riskLevel,
        snapshot.overdueDebtAmount,
      );
    }
  }

  async getClassPaymentRequestById(id: string): Promise<ClassPaymentRequest> {
    assertRequestId(id);
    const request = await this.classRequestModel
      .findById(id)
      .populate('classId', 'name subject')
      .populate('createdBy', 'name email');
    if (!request) {
      throw new NotFoundException('Không tìm thấy yêu cầu');
    }
    return request;
  }

  async getStudentsByClassRequest(classRequestId: string): Promise<{
    total: number;
    paid: number;
    pending: number;
    students: StudentPaymentRequest[];
  }> {
    assertRequestId(classRequestId);
    const students = await this.studentRequestModel
      .find({ classPaymentRequestId: new Types.ObjectId(classRequestId) })
      .populate('studentId', 'name email studentCode')
      .sort({ studentName: 1 });

    const paid = students.filter(
      (s) => s.status === StudentPaymentRequestStatus.PAID,
    ).length;
    const pending = students.filter(
      (s) => s.status === StudentPaymentRequestStatus.PENDING,
    ).length;

    return {
      total: students.length,
      paid,
      pending,
      students,
    };
  }

  /**
   * FIN-01: huỷ khoản thu của lớp (phần dữ liệu khoản thu). Trả về id các khoản HS đã
   * huỷ để PaymentsService đóng giao dịch đang mở và huỷ link PayOS của chúng.
   * - Khoản đã huỷ từ trước (wasCancelled): huỷ nốt khoản HS còn sót theo lý do cũ;
   *   PaymentsService trả 409 PAYMENT_REQUEST_ALREADY_CANCELLED nếu không còn gì phải dọn.
   * - Không còn khoản chưa thanh toán: 409 PAYMENT_REQUEST_NOTHING_TO_CANCEL.
   * - Khoản đã PAID giữ nguyên. Chuyển trạng thái có điều kiện, nên webhook đến cùng lúc
   *   chỉ một bên thắng cho mỗi khoản HS.
   */
  async cancelClassPaymentRequest(
    id: string,
    cancelledBy: string | Types.ObjectId,
    reason: string,
  ): Promise<{
    /** Mọi khoản HS ở trạng thái đã huỷ của khoản thu này. */
    cancelledRequestIds: string[];
    /** Số khoản HS chuyển sang đã huỷ trong lần gọi này. */
    newlyCancelled: number;
    /** Khoản thu của lớp đã huỷ từ trước lần gọi này. */
    wasCancelled: boolean;
  }> {
    assertRequestId(id);
    const classObjectId = new Types.ObjectId(id);
    const request = await this.classRequestModel.findById(id);
    if (!request) {
      throw new NotFoundException('Không tìm thấy yêu cầu');
    }
    if (request.status === ClassPaymentRequestStatus.CANCELLED) {
      const done = await this.cancelStudentRequests(classObjectId, {
        cancelledBy:
          request.cancelledBy ?? new Types.ObjectId(String(cancelledBy)),
        cancelledAt: request.cancelledAt ?? new Date(),
        cancelReason: request.cancelReason ?? reason,
      });
      return { ...done, wasCancelled: true };
    }
    const openFilter = {
      classPaymentRequestId: classObjectId,
      status: { $in: CANCELLABLE_STUDENT_STATUSES },
    };
    const open = await this.studentRequestModel
      .find(openFilter, { _id: 1 })
      .lean();
    if (open.length === 0) {
      throw new ConflictException({
        statusCode: 409,
        code: 'PAYMENT_REQUEST_NOTHING_TO_CANCEL',
        message: 'Khoản thu không còn khoản nào chưa thanh toán để huỷ',
      });
    }

    const cancelledAt = new Date();
    const audit = {
      cancelledBy: new Types.ObjectId(String(cancelledBy)),
      cancelledAt,
      cancelReason: reason,
    };
    // Đổi trạng thái lớp có điều kiện: 2 admin huỷ cùng lúc thì chỉ một người thắng.
    const flipped = await this.classRequestModel.findOneAndUpdate(
      { _id: classObjectId, status: { $ne: ClassPaymentRequestStatus.CANCELLED } },
      {
        $set: { status: ClassPaymentRequestStatus.CANCELLED, ...audit },
        $unset: { activePeriodKey: 1 }, // FIN-03: được tạo lại cùng kỳ
      },
      { new: true },
    );
    if (!flipped) throw alreadyCancelled();

    const done = await this.cancelStudentRequests(classObjectId, audit);
    return { ...done, wasCancelled: false };
  }

  /** Huỷ các khoản HS chưa trả (có điều kiện: webhook có thể đã kịp chuyển PAID). */
  private async cancelStudentRequests(
    classPaymentRequestId: Types.ObjectId,
    audit: {
      cancelledBy: Types.ObjectId;
      cancelledAt: Date;
      cancelReason: string;
    },
  ): Promise<{ cancelledRequestIds: string[]; newlyCancelled: number }> {
    const updated = await this.studentRequestModel.updateMany(
      { classPaymentRequestId, status: { $in: CANCELLABLE_STUDENT_STATUSES } },
      { $set: { status: StudentPaymentRequestStatus.CANCELLED, ...audit } },
    );
    const cancelled = await this.studentRequestModel
      .find(
        { classPaymentRequestId, status: StudentPaymentRequestStatus.CANCELLED },
        { _id: 1 },
      )
      .lean();
    return {
      cancelledRequestIds: cancelled.map((r) => String(r._id)),
      newlyCancelled: updated.modifiedCount,
    };
  }

  async approveException(
    classRequestId: string,
    adminId: string,
  ): Promise<ClassPaymentRequest> {
    return this.decideException(
      classRequestId,
      { $set: { status: ClassPaymentRequestStatus.ACTIVE } },
      {
        exceptionApprovedAt: new Date(),
        exceptionApprovedBy: new Types.ObjectId(adminId),
      },
    );
  }

  /**
   * Từ chối ngoại lệ là huỷ khoản thu: huỷ mọi khoản HS còn nợ, kể cả quá hạn; khoản đã PAID giữ
   * nguyên. Trả kèm id các khoản HS đã huỷ để PaymentsService đóng giao dịch đang mở.
   * Lỗi sau khi khoản của lớp đã huỷ thì chạy lại bằng cancelClassPaymentRequest.
   */
  async rejectException(
    classRequestId: string,
    adminId: string,
    reason?: string,
  ): Promise<{ request: ClassPaymentRequest; cancelledRequestIds: string[] }> {
    const audit = {
      cancelledBy: new Types.ObjectId(adminId),
      cancelledAt: new Date(),
      cancelReason: reason ?? DEFAULT_REJECT_REASON,
    };
    const request = await this.decideException(
      classRequestId,
      {
        $set: { status: ClassPaymentRequestStatus.CANCELLED, ...audit },
        $unset: { activePeriodKey: 1 }, // FIN-03: được tạo lại cùng kỳ
      },
      {
        exceptionRejectedAt: audit.cancelledAt,
        exceptionRejectedBy: audit.cancelledBy,
        ...(reason ? { exceptionRejectedReason: reason } : {}),
      },
    );
    const { cancelledRequestIds } = await this.cancelStudentRequests(
      request._id as Types.ObjectId,
      audit,
    );
    return { request, cancelledRequestIds };
  }

  /**
   * Duyệt hoặc từ chối khoản đang chờ ngoại lệ. Đổi trạng thái có điều kiện: hai admin bấm cùng
   * lúc thì chỉ một người thắng, người kia nhận 400 nói rõ khoản đã được xử lý thế nào.
   */
  private async decideException(
    classRequestId: string,
    update: UpdateQuery<ClassPaymentRequest>,
    decision: Partial<NonNullable<ClassPaymentRequest['financialSnapshot']>>,
  ): Promise<ClassPaymentRequestDocument> {
    assertRequestId(classRequestId);
    const found = await this.classRequestModel.findById(classRequestId);
    if (!found) {
      throw new NotFoundException('Không tìm thấy yêu cầu');
    }
    // Khoản không có ảnh chụp tài chính (null) thì không ghi được trường con.
    const snapshot = found.financialSnapshot
      ? Object.fromEntries(
          Object.entries({ ...decision, snapshotAt: new Date() }).map(
            ([key, value]) => [`financialSnapshot.${key}`, value],
          ),
        )
      : {};
    const decided = await this.classRequestModel.findOneAndUpdate(
      { _id: found._id, status: ClassPaymentRequestStatus.PENDING_EXCEPTION },
      { ...update, $set: { ...update.$set, ...snapshot } },
      { new: true },
    );
    if (decided) return decided;
    const current = await this.classRequestModel.findById(classRequestId);
    throw new BadRequestException(whyNotPendingException(current ?? found));
  }

  // ==================== STUDENT METHODS ====================

  async getStudentPaymentRequests(
    studentId: string,
    status?: StudentPaymentRequestStatus,
  ): Promise<StudentPaymentRequest[]> {
    const query: any = { studentId: new Types.ObjectId(studentId) };
    if (status) {
      query.status = status;
    } else {
      // Mặc định lấy pending và overdue
      query.status = {
        $in: [
          StudentPaymentRequestStatus.PENDING,
          StudentPaymentRequestStatus.OVERDUE,
        ],
      };
    }
    return this.studentRequestModel.find(query).sort({ dueDate: 1 });
  }

  async getAllStudentPaymentRequests(
    studentId: string,
  ): Promise<StudentPaymentRequest[]> {
    return this.studentRequestModel
      .find({ studentId: new Types.ObjectId(studentId) })
      .sort({ createdAt: -1 });
  }

  /**
   * GET /payment-requests/:id (SEC-04): admin xem mọi yêu cầu; HS chỉ yêu cầu của mình;
   * PH chỉ yêu cầu của con (childrenIds + childEmail). GV và người khác: 404.
   * Không có và không được xem trả cùng một 404 để không lộ yêu cầu có tồn tại hay không.
   */
  async getStudentPaymentRequestById(
    actor: Actor,
    id: string,
  ): Promise<StudentPaymentRequest> {
    assertRequestId(id);
    const request = await this.studentRequestModel.findById(id);
    if (!request || !(await this.canViewStudentRequest(actor, request.studentId))) {
      notFound();
    }
    return request;
  }

  private async canViewStudentRequest(
    actor: Actor,
    studentId: unknown,
  ): Promise<boolean> {
    if (this.authz.isAdmin(actor)) return true;
    if (actor.role === UserRole.Student) return sameId(actor.id, studentId);
    if (actor.role === UserRole.Parent) {
      const id = toIdString(studentId);
      return !!id && (await this.authz.getChildIds(actor)).has(id);
    }
    return false;
  }

  // ==================== PARENT METHODS ====================

  /**
   * GET /payment-requests/my-children: mọi con của PH (childrenIds + childEmail, chỉ role student),
   * mỗi con 1 phần tử { studentId, studentName, requests } (hình dạng giữ nguyên như trước).
   * Thứ tự như GET /users/:id/children: con qua childEmail trước, rồi theo thứ tự childrenIds.
   */
  async getChildrenPaymentRequests(actor: Actor): Promise<
    {
      studentId: string;
      studentName: string;
      requests: StudentPaymentRequest[];
    }[]
  > {
    const ids = [...(await this.authz.getChildIds(actor))].filter(isObjectIdString);
    if (ids.length === 0) return [];

    const children = await this.userModel
      .find(
        { _id: { $in: ids.map((id) => new Types.ObjectId(id)) }, role: UserRole.Student },
        { name: 1, email: 1 },
      )
      .lean<Array<{ _id: Types.ObjectId; name: string; email?: string }>>()
      .exec();
    if (children.length === 0) return [];

    const rank = (c: { _id: Types.ObjectId; email?: string }) => {
      if (actor.childEmail && c.email === actor.childEmail) return -1;
      const i = actor.childrenIds.indexOf(c._id.toString());
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    children.sort((a, b) => rank(a) - rank(b));

    const requests = await this.studentRequestModel
      .find({ studentId: { $in: children.flatMap((c) => idVariants(c._id)) } })
      .sort({ createdAt: -1 });
    const byStudent = new Map<string, StudentPaymentRequest[]>();
    for (const r of requests) {
      const key = toIdString(r.studentId);
      if (!key) continue;
      const list = byStudent.get(key) ?? [];
      list.push(r);
      byStudent.set(key, list);
    }

    return children.map((c) => ({
      studentId: c._id.toString(),
      studentName: c.name,
      requests: byStudent.get(c._id.toString()) ?? [],
    }));
  }

  // ==================== PAYMENT HELPERS ====================

  /**
   * FIN-01: chỉ chuyển sang PAID các khoản còn nợ (PENDING/OVERDUE); không bao giờ đổi
   * khoản đã huỷ hoặc đã trả bằng giao dịch khác. Trả `unsettled` = số khoản KHÔNG thuộc
   * về giao dịch này sau khi cập nhật, để PaymentsService gắn cờ đối soát (hoàn tiền).
   * Gọi lại cho cùng giao dịch (webhook gửi lại) thì `unsettled = 0`.
   */
  async markAsPaid(
    requestIds: string[],
    paymentId: Types.ObjectId,
    paidAt: Date = new Date(),
  ): Promise<{ settled: number; unsettled: number }> {
    const objectIds = requestIds.map((id) => new Types.ObjectId(id));

    await this.studentRequestModel.updateMany(
      { _id: { $in: objectIds }, status: { $in: CANCELLABLE_STUDENT_STATUSES } },
      {
        $set: {
          status: StudentPaymentRequestStatus.PAID,
          paidAt,
          paymentId,
        },
      },
    );
    const after = await this.studentRequestModel.find(
      { _id: { $in: objectIds } },
      { status: 1, paymentId: 1 },
    );
    const settled = after.filter(
      (r) =>
        r.status === StudentPaymentRequestStatus.PAID &&
        String(r.paymentId) === String(paymentId),
    ).length;
    // Chỉ tính khoản có thật: khoản đã huỷ hoặc đã trả bằng giao dịch khác.
    const result = { settled, unsettled: after.length - settled };

    await this.recomputeClassTotals(objectIds);
    return result;
  }

  /** Tính lại số đã thu và ảnh chụp tài chính của các khoản thu lớp chứa những khoản HS này. */
  private async recomputeClassTotals(
    studentRequestIds: Types.ObjectId[],
  ): Promise<void> {
    const requests = await this.studentRequestModel.find({
      _id: { $in: studentRequestIds },
    });

    const classRequestIds = [
      ...new Set(requests.map((r) => r.classPaymentRequestId.toString())),
    ];

    for (const classRequestId of classRequestIds) {
      const paidRequests = await this.studentRequestModel.find({
        classPaymentRequestId: new Types.ObjectId(classRequestId),
        status: StudentPaymentRequestStatus.PAID,
      });

      const totalCollected = paidRequests.reduce(
        (sum, r) => sum + r.finalAmount,
        0,
      );

      await this.classRequestModel.findByIdAndUpdate(classRequestId, {
        paidCount: paidRequests.length,
        totalCollected,
      });

      await this.recomputeClassFinancialSnapshot(classRequestId);
    }
  }

  // ==================== ĐỐI SOÁT (FIN-02) ====================

  /** Các khoản HS đang được trả bằng giao dịch này (PAID và paymentId trỏ tới nó). */
  async findRequestsPaidBy(
    paymentId: Types.ObjectId,
  ): Promise<Array<{ _id: Types.ObjectId; finalAmount: number }>> {
    return this.studentRequestModel
      .find(
        { paymentId, status: StudentPaymentRequestStatus.PAID },
        { _id: 1, finalAmount: 1 },
      )
      .lean();
  }

  /** Các khoản còn nợ (PENDING/OVERDUE) trong danh sách. */
  async findDueRequests(
    requestIds: Types.ObjectId[],
  ): Promise<
    Array<{ _id: Types.ObjectId; finalAmount: number; title: string }>
  > {
    return this.studentRequestModel
      .find(
        {
          _id: { $in: requestIds },
          status: { $in: CANCELLABLE_STUDENT_STATUSES },
        },
        { _id: 1, finalAmount: 1, title: 1 },
      )
      .lean();
  }

  /**
   * Gỡ một khoản khỏi giao dịch đã hoàn hết: chuyển sang giao dịch `to` nếu có, không thì
   * mở lại thành còn nợ. Có điều kiện theo paymentId nên gọi lại không ảnh hưởng gì.
   */
  async releaseRequest(
    requestId: Types.ObjectId,
    from: Types.ObjectId,
    to?: { paymentId: Types.ObjectId; paidAt: Date },
  ): Promise<void> {
    await this.studentRequestModel.updateOne(
      {
        _id: requestId,
        paymentId: from,
        status: StudentPaymentRequestStatus.PAID,
      },
      to
        ? { $set: { paymentId: to.paymentId, paidAt: to.paidAt } }
        : {
            $set: { status: StudentPaymentRequestStatus.PENDING },
            $unset: { paymentId: 1, paidAt: 1 },
          },
    );
  }

  /**
   * Bước cuối sau khi gỡ khoản: khoản còn nợ mà khoản thu lớp đã huỷ thì huỷ theo (đọc
   * trạng thái lớp SAU khi mở lại, vì admin có thể vừa huỷ), rồi tính lại số liệu lớp.
   */
  async finishRelease(requestIds: Types.ObjectId[]): Promise<void> {
    const classIds = await this.studentRequestModel.distinct(
      'classPaymentRequestId',
      { _id: { $in: requestIds }, status: { $in: CANCELLABLE_STUDENT_STATUSES } },
    );
    const cancelled = await this.classRequestModel.find({
      _id: { $in: classIds },
      status: ClassPaymentRequestStatus.CANCELLED,
    });
    for (const cls of cancelled) {
      await this.studentRequestModel.updateMany(
        {
          _id: { $in: requestIds },
          classPaymentRequestId: cls._id,
          status: { $in: CANCELLABLE_STUDENT_STATUSES },
        },
        {
          $set: {
            status: StudentPaymentRequestStatus.CANCELLED,
            cancelledBy: cls.cancelledBy,
            cancelledAt: cls.cancelledAt ?? new Date(),
            cancelReason: cls.cancelReason,
          },
        },
      );
    }
    await this.recomputeClassTotals(requestIds);
  }

  /** Có khoản nào trong danh sách đã bị huỷ không (kiểm lại sau khi tạo link thanh toán). */
  async hasCancelledRequest(requestIds: Types.ObjectId[]): Promise<boolean> {
    return !!(await this.studentRequestModel.exists({
      _id: { $in: requestIds },
      status: StudentPaymentRequestStatus.CANCELLED,
    }));
  }

  async validateRequestsForPayment(
    requestIds: string[],
    studentId: string,
  ): Promise<{ requests: StudentPaymentRequest[]; totalAmount: number }> {
    const requests = await this.studentRequestModel.find({
      _id: { $in: requestIds.map((id) => new Types.ObjectId(id)) },
      studentId: new Types.ObjectId(studentId),
      status: {
        $in: [
          StudentPaymentRequestStatus.PENDING,
          StudentPaymentRequestStatus.OVERDUE,
        ],
      },
    });

    if (requests.length !== requestIds.length) {
      throw new BadRequestException(
        'Một số yêu cầu không hợp lệ hoặc đã được thanh toán',
      );
    }

    const classRequestIds = [
      ...new Set(requests.map((r) => r.classPaymentRequestId.toString())),
    ];
    const classRequests = await this.classRequestModel.find({
      _id: { $in: classRequestIds.map((id) => new Types.ObjectId(id)) },
    });

    // Khoản HS không còn bản ghi lớp (ghi dở dang) cũng bị chặn.
    const hasBlockedClassRequest =
      classRequests.length !== classRequestIds.length ||
      classRequests.some((r) => r.status !== ClassPaymentRequestStatus.ACTIVE);
    if (hasBlockedClassRequest) {
      throw new BadRequestException(
        'Yêu cầu học phí đang chờ duyệt ngoại lệ hoặc đã bị hủy, chưa thể thanh toán',
      );
    }

    const totalAmount = requests.reduce((sum, r) => sum + r.finalAmount, 0);

    return { requests, totalAmount };
  }

  private getFinancialInputs(
    dto: CreateClassPaymentRequestDto,
  ): FinancialInputs {
    return {
      expectedCollectionRate: dto.expectedCollectionRate ?? 0.97,
      estimatedCost: dto.estimatedCost ?? 0,
      minProfitTarget: dto.minProfitTarget ?? 0,
      scholarshipCapPercent: dto.scholarshipCapPercent ?? 40,
      capExceedPolicy: dto.capExceedPolicy ?? 'block',
      capExceedReason: dto.capExceedReason,
    };
  }

  private computeRiskLevel(snapshot: FinancialSnapshot): FinancialRiskLevel {
    if (snapshot.actualProfit < 0 || snapshot.isCapExceeded) {
      return 'red';
    }

    const profitGapRatio =
      snapshot.minProfitTarget <= 0
        ? 1
        : snapshot.actualProfit / snapshot.minProfitTarget;

    if (profitGapRatio < 0.8 || snapshot.actualCollectionRate < 0.85) {
      return 'yellow';
    }

    return 'green';
  }

  private buildFinancialSnapshot(
    amount: number,
    studentRequests: Array<{
      discountAmount: number;
      finalAmount: number;
      status: StudentPaymentRequestStatus;
      dueDate?: Date;
    }>,
    inputs: FinancialInputs,
    collectedRevenue: number,
    overdueDebtAmount: number,
  ): FinancialSnapshot {
    const studentCount = studentRequests.length;
    const listedRevenue = amount * studentCount;
    const scholarshipDiscountTotal = studentRequests.reduce(
      (sum, r) => sum + r.discountAmount,
      0,
    );
    const scholarshipDiscountRatio =
      listedRevenue > 0 ? scholarshipDiscountTotal / listedRevenue : 0;
    const estimatedRevenue =
      (listedRevenue - scholarshipDiscountTotal) *
      inputs.expectedCollectionRate;
    const projectedProfit = estimatedRevenue - inputs.estimatedCost;

    const discountCapAmount =
      listedRevenue -
      (inputs.estimatedCost + inputs.minProfitTarget) /
        Math.max(inputs.expectedCollectionRate, 0.01);

    const capByPercent =
      listedRevenue * (Math.max(0, inputs.scholarshipCapPercent) / 100);
    const effectiveCap = Math.max(0, Math.min(discountCapAmount, capByPercent));
    const isCapExceeded = scholarshipDiscountTotal > effectiveCap;

    const outstandingAmount = Math.max(
      studentRequests.reduce((sum, r) => sum + r.finalAmount, 0) -
        collectedRevenue,
      0,
    );
    const actualCollectionRate =
      listedRevenue > 0 ? collectedRevenue / listedRevenue : 0;
    const actualProfit = collectedRevenue - inputs.estimatedCost;

    const snapshot: FinancialSnapshot = {
      listedRevenue,
      scholarshipDiscountTotal,
      scholarshipDiscountRatio,
      expectedCollectionRate: inputs.expectedCollectionRate,
      estimatedRevenue,
      estimatedCost: inputs.estimatedCost,
      minProfitTarget: inputs.minProfitTarget,
      projectedProfit,
      discountCapAmount: effectiveCap,
      discountCapPercent: inputs.scholarshipCapPercent,
      collectedRevenue,
      outstandingAmount,
      overdueDebtAmount,
      actualCollectionRate,
      actualProfit,
      riskLevel: 'green',
      isCapExceeded,
      capExceedPolicy: inputs.capExceedPolicy,
      capExceedReason: inputs.capExceedReason,
      snapshotAt: new Date(),
    };

    snapshot.riskLevel = this.computeRiskLevel(snapshot);
    return snapshot;
  }

  private async recomputeClassFinancialSnapshot(
    classRequestId: string,
  ): Promise<void> {
    const classRequest = await this.classRequestModel.findById(classRequestId);
    if (!classRequest || !classRequest.financialSnapshot) {
      return;
    }

    const students = await this.studentRequestModel.find({
      classPaymentRequestId: new Types.ObjectId(classRequestId),
    });

    const collectedRevenue = students
      .filter((r) => r.status === StudentPaymentRequestStatus.PAID)
      .reduce((sum, r) => sum + r.finalAmount, 0);

    const overdueDebtAmount = students
      .filter((r) => isOverdueDebt(r))
      .reduce((sum, r) => sum + r.finalAmount, 0);

    const snapshot = this.buildFinancialSnapshot(
      classRequest.amount,
      students,
      {
        expectedCollectionRate:
          classRequest.financialSnapshot.expectedCollectionRate ?? 0.97,
        estimatedCost: classRequest.financialSnapshot.estimatedCost ?? 0,
        minProfitTarget: classRequest.financialSnapshot.minProfitTarget ?? 0,
        scholarshipCapPercent:
          classRequest.financialSnapshot.discountCapPercent ?? 40,
        capExceedPolicy:
          classRequest.financialSnapshot.capExceedPolicy ?? 'block',
        capExceedReason: classRequest.financialSnapshot.capExceedReason,
      },
      collectedRevenue,
      overdueDebtAmount,
    );

    classRequest.financialSnapshot = {
      ...classRequest.financialSnapshot,
      ...snapshot,
    };

    classRequest.paidCount = students.filter(
      (r) => r.status === StudentPaymentRequestStatus.PAID,
    ).length;
    classRequest.totalCollected = collectedRevenue;
    await classRequest.save();
  }
}
