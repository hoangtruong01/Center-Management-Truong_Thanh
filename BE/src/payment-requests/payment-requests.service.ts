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
  type ChargeAction,
  type ChargeAdjustment,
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
import type { ChangeChargeDto } from './dto/change-charge.dto';
import { DEFAULT_REJECT_REASON } from './dto/reject-exception.dto';
import { Page, paginate } from '../common/pagination/page-query';
import { searchIn } from '../common/pagination/search';
import { inBranch } from '../utils/branch-id';
import { addDaysToDateKey, vnDateKey, vnMonthKey } from '../utils/vn-time';
import {
  UNPAID_STATUSES,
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
import {
  type ChargeDiscount,
  ScholarshipDiscountService,
} from '../scholarships/scholarship-discount.service';
import { formatVnd } from '../utils/format-vnd';
import { PERIOD_PATTERN } from '../scholarships/scholarship-rules';
import { ScholarshipSettingsService } from '../scholarships/scholarship-settings.service';
import type { ScholarshipSettings } from '../scholarships/schemas/scholarship-settings.schema';

/** Khoản HS còn nợ: huỷ được, và là trạng thái duy nhất được chuyển sang PAID. */
const CANCELLABLE_STUDENT_STATUSES = [
  StudentPaymentRequestStatus.PENDING,
  StudentPaymentRequestStatus.OVERDUE,
];

/** Các con số ở đầu trang học phí của admin. */
export interface ClassPaymentSummary {
  requestCount: number;
  /** Gồm cả tiền đã nhận của khoản thu đã huỷ. Các số khác không tính khoản đã huỷ. */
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

const CHARGE_ERRORS = {
  CHARGE_ALREADY_PAID: 'Khoản này đã được đóng nên không sửa được',
  CHARGE_CANCELLED: 'Khoản này đã bị huỷ',
  CHARGE_WAIVED: 'Khoản này đang được miễn. Bỏ miễn trước rồi mới sửa.',
  CHARGE_NOT_WAIVED: 'Khoản này không ở trạng thái được miễn',
  CHARGE_PENDING_EXCEPTION:
    'Khoản thu của lớp đang chờ duyệt ngoại lệ. Duyệt hoặc từ chối trước rồi mới sửa từng em.',
  CHARGE_CHANGED:
    'Khoản này vừa được người khác sửa. Tải lại danh sách để xem số mới.',
};

export function chargeConflict(code: keyof typeof CHARGE_ERRORS): ConflictException {
  return new ConflictException({
    statusCode: 409,
    code,
    message: CHARGE_ERRORS[code],
  });
}

function chargeInvalid(
  code: 'CHARGE_AMOUNT_INVALID' | 'CHARGE_DUE_DATE_INVALID',
  message: string,
): BadRequestException {
  return new BadRequestException({ statusCode: 400, code, message });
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

/**
 * Kỳ để tính học bổng: periodKey nếu là một tháng; kỳ tự đặt ("HK1-2027") thì lấy tháng của hạn
 * nộp, không có hạn nộp thì tháng tạo.
 */
export function scholarshipPeriodOf(request: {
  periodKey?: string;
  dueDate?: Date;
  createdAt?: Date;
}): string {
  if (request.periodKey && PERIOD_PATTERN.test(request.periodKey)) {
    return request.periodKey;
  }
  return vnMonthKey(request.dueDate ?? request.createdAt ?? new Date());
}

/** Phần học bổng và số phải trả của một khoản học sinh. */
export function pricingOf(baseAmount: number, discount: ChargeDiscount | null) {
  const discountAmount = discount?.discountAmount ?? 0;
  const finalAmount = Math.max(baseAmount - discountAmount, 0);
  return {
    scholarshipId: discount?.scholarshipId,
    scholarshipMode: discount?.mode,
    scholarshipPercent: discount?.mode === 'percent' ? discount.value : 0,
    scholarshipType: discount?.legacyCode,
    scholarshipTypeName: discount?.typeName,
    discountAmount,
    finalAmount,
    status:
      finalAmount === 0
        ? StudentPaymentRequestStatus.PAID
        : StudentPaymentRequestStatus.PENDING,
    paidAt: finalAmount === 0 ? new Date() : undefined,
  };
}

/** Khoản học sinh, phụ huynh nhận: không có loại học bổng (thông tin riêng của gia đình). */
export type FamilyPaymentRequest = Omit<
  StudentPaymentRequest,
  'scholarshipId' | 'scholarshipType' | 'scholarshipTypeName'
> & { isOverdue: boolean };

/** Kèm isOverdue tính lúc đọc: trạng thái overdue không được ghi vào database (NTF-01). */
function withOverdue(request: StudentPaymentRequestDocument) {
  return {
    ...request.toObject<StudentPaymentRequest>(),
    isOverdue: isOverdueDebt(request),
  };
}

/** Khoản vừa đóng, huỷ, miễn hoặc chưa được duyệt. App đang dò theo câu chữ nên giữ nguyên `message`. */
function chargeNotPayable(message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    code: 'CHARGE_NOT_PAYABLE',
    message,
  });
}

/** Khoản học sinh trả cho admin, kèm lịch sử sửa. Cần đọc ra với `+adjustments`. */
function toAdminView(request: StudentPaymentRequestDocument) {
  return { ...withOverdue(request), adjustments: request.adjustments ?? [] };
}

export type AdminPaymentRequest = ReturnType<typeof toAdminView>;

function toFamilyView(
  request: StudentPaymentRequestDocument,
): FamilyPaymentRequest {
  const view = withOverdue(request);
  delete view.scholarshipId;
  delete view.scholarshipType;
  delete view.scholarshipTypeName;
  return view;
}

/** Một khoản học sinh vừa đổi số tiền phải trả. */
export interface RepricedRequest {
  id: string;
  className: string;
  title: string;
  from: number;
  to: number;
  discountAmount: number;
  /** Khoản của lớp đang chờ duyệt thì gia đình chưa thấy. */
  visibleToFamily: boolean;
}

/** Một lần sửa khoản học sinh đã ghi xong (FIN-04). */
export interface ChargeChange {
  charge: StudentPaymentRequestDocument;
  action: ChargeAction;
  from: ChargeAdjustment['from'];
  to: ChargeAdjustment['to'];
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
    private readonly discounts: ScholarshipDiscountService,
    private readonly scholarshipSettings: ScholarshipSettingsService,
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

    const [discountOf, settings] = await Promise.all([
      this.discounts.forStudents(students),
      this.scholarshipSettings.get(),
    ]);
    const financialInputs = this.getFinancialInputs(dto, settings);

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
    const scholarshipPeriod = scholarshipPeriodOf(classRequest);
    const studentRequests = students.map((student) => ({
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
      ...pricingOf(
        amount,
        discountOf(String(student._id), scholarshipPeriod, amount),
      ),
    }));

    const initialSnapshot = this.buildFinancialSnapshot(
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
      classRequest.neverApproved = true;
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
    status?: ClassPaymentRequestStatus,
  ): FilterQuery<ClassPaymentRequestDocument> {
    const statuses = status ? [status] : [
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
    status?: ClassPaymentRequestStatus,
  ): Promise<FilterQuery<ClassPaymentRequestDocument>> {
    const classesInBranch = branchId
      ? await this.classModel.distinct('_id', inBranch(branchId)).exec()
      : undefined;
    return {
      $and: [
        this.classRequestFilter(classId, includeCancelled, status),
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
        await this.classRequestSearch(
          query,
          query.includeCancelled === 'true',
          query.status,
        ),
      ),
      query,
    );
    await this.applyLiveOverdue(page.items);
    return page;
  }

  async getClassPaymentSummary(
    query: ClassPaymentSummaryDto,
  ): Promise<ClassPaymentSummary> {
    const [filter, withCancelled] = await Promise.all([
      this.classRequestSearch(query),
      this.classRequestSearch(query, true),
    ]);
    const [[totals], [collected], classCount, overdue] = await Promise.all([
      this.classRequestModel
        .aggregate<
          Pick<ClassPaymentSummary, 'requestCount' | 'unpaidCount'>
        >([
          { $match: filter },
          {
            $group: {
              _id: null,
              requestCount: { $sum: 1 },
              totalStudents: { $sum: '$totalStudents' },
              paidCount: { $sum: '$paidCount' },
              waivedCount: { $sum: '$waivedCount' },
            },
          },
          {
            $project: {
              _id: 0,
              requestCount: 1,
              unpaidCount: {
                $subtract: [
                  '$totalStudents',
                  { $add: ['$paidCount', '$waivedCount'] },
                ],
              },
            },
          },
        ])
        .exec(),
      // Huỷ khoản thu không trả lại tiền các em đã đóng, nên vẫn cộng vào "Đã thu".
      this.classRequestModel
        .aggregate<Pick<ClassPaymentSummary, 'totalCollected'>>([
          { $match: withCancelled },
          { $group: { _id: null, totalCollected: { $sum: '$totalCollected' } } },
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
      requestCount: totals?.requestCount ?? 0,
      totalCollected: collected?.totalCollected ?? 0,
      unpaidCount: totals?.unpaidCount ?? 0,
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
    waived: number;
    students: AdminPaymentRequest[];
  }> {
    assertRequestId(classRequestId);
    const students = await this.studentRequestModel
      .find({ classPaymentRequestId: new Types.ObjectId(classRequestId) })
      .select('+adjustments')
      .populate('studentId', 'name email studentCode')
      .populate('adjustments.by', 'name')
      .sort({ studentName: 1 });

    // Khoản thu còn hiệu lực: em rời lớp vẫn có dòng đã huỷ nhưng không tính vào sĩ số.
    const active = await this.classRequestModel.exists({
      _id: classRequestId,
      status: { $ne: ClassPaymentRequestStatus.CANCELLED },
    });
    const leftCount = active
      ? students.filter(
          (s) => s.status === StudentPaymentRequestStatus.CANCELLED,
        ).length
      : 0;
    const paid = students.filter(
      (s) => s.status === StudentPaymentRequestStatus.PAID,
    ).length;
    const pending = students.filter(
      (s) => UNPAID_STATUSES.includes(s.status),
    ).length;

    return {
      total: students.length - leftCount,
      paid,
      pending,
      waived: students.filter(
        (s) => s.status === StudentPaymentRequestStatus.WAIVED,
      ).length,
      students: students.map(toAdminView),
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
    // Khoản chưa từng được duyệt thì huỷ cả khoản 0đ, như khi từ chối.
    const includeFree =
      !!request.neverApproved ||
      request.status === ClassPaymentRequestStatus.PENDING_EXCEPTION;
    if (request.status === ClassPaymentRequestStatus.CANCELLED) {
      const done = await this.cancelStudentRequests(
        classObjectId,
        {
          cancelledBy:
            request.cancelledBy ?? new Types.ObjectId(String(cancelledBy)),
          cancelledAt: request.cancelledAt ?? new Date(),
          cancelReason: request.cancelReason ?? reason,
        },
        includeFree,
      );
      return { ...done, wasCancelled: true };
    }
    const open = await this.studentRequestModel
      .find(this.cancellableFilter(classObjectId, includeFree), { _id: 1 })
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
        $set: {
          status: ClassPaymentRequestStatus.CANCELLED,
          ...audit,
          ...(includeFree ? { neverApproved: true } : {}),
        },
        $unset: { activePeriodKey: 1 }, // FIN-03: được tạo lại cùng kỳ
      },
      { new: true },
    );
    if (!flipped) throw alreadyCancelled();

    const done = await this.cancelStudentRequests(
      classObjectId,
      audit,
      includeFree,
    );
    return { ...done, wasCancelled: false };
  }

  /** Khoản HS huỷ được: còn nợ, và khoản 0đ (học bổng 100%, không có giao dịch) nếu `includeFree`. */
  private cancellableFilter(
    classPaymentRequestId: Types.ObjectId,
    includeFree: boolean,
  ): FilterQuery<StudentPaymentRequestDocument> {
    const owing = { status: { $in: CANCELLABLE_STUDENT_STATUSES } };
    const free = {
      status: StudentPaymentRequestStatus.PAID,
      finalAmount: 0,
      paymentId: null,
    };
    return {
      classPaymentRequestId,
      ...(includeFree ? { $or: [owing, free] } : owing),
    };
  }

  /** Huỷ các khoản HS chưa trả (có điều kiện: webhook có thể đã kịp chuyển PAID). */
  private async cancelStudentRequests(
    classPaymentRequestId: Types.ObjectId,
    audit: {
      cancelledBy: Types.ObjectId;
      cancelledAt: Date;
      cancelReason: string;
    },
    includeFree = false,
  ): Promise<{ cancelledRequestIds: string[]; newlyCancelled: number }> {
    const updated = await this.studentRequestModel.updateMany(
      this.cancellableFilter(classPaymentRequestId, includeFree),
      {
        $set: { status: StudentPaymentRequestStatus.CANCELLED, ...audit },
        $unset: { paidAt: 1 },
      },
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
  ): Promise<ClassPaymentRequestDocument> {
    return this.decideException(
      classRequestId,
      {
        $set: { status: ClassPaymentRequestStatus.ACTIVE },
        $unset: { neverApproved: 1 },
      },
      {
        exceptionApprovedAt: new Date(),
        exceptionApprovedBy: new Types.ObjectId(adminId),
      },
    );
  }

  /**
   * Từ chối ngoại lệ là huỷ khoản thu: huỷ mọi khoản HS còn nợ, kể cả quá hạn, và khoản 0đ của
   * HS giảm 100%. Khoản đã đóng tiền thật giữ nguyên. Trả kèm id các khoản HS đã huỷ để PaymentsService đóng giao dịch đang mở.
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
        // neverApproved: khoản cũ chưa có dấu này cũng không bao giờ hiện với gia đình.
        $set: {
          status: ClassPaymentRequestStatus.CANCELLED,
          neverApproved: true,
          ...audit,
        },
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
      true,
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

  /**
   * Tổng học bổng đã giảm của các khoản tạo trong [from, to). Không tính khoản đã huỷ và khoản chờ
   * duyệt; khoản thu của lớp đã huỷ thì chỉ còn tính khoản đã đóng tiền thật.
   */
  async sumScholarshipDiscount(range: {
    from: Date;
    to: Date;
  }): Promise<number> {
    const [row] = await this.studentRequestModel.aggregate<{ total: number }>([
      {
        $match: {
          createdAt: { $gte: range.from, $lt: range.to },
          status: { $ne: StudentPaymentRequestStatus.CANCELLED },
          discountAmount: { $gt: 0 },
        },
      },
      {
        $lookup: {
          from: this.classRequestModel.collection.name,
          localField: 'classPaymentRequestId',
          foreignField: '_id',
          as: 'classRequest',
        },
      },
      {
        $match: {
          $or: [
            { 'classRequest.status': ClassPaymentRequestStatus.ACTIVE },
            {
              'classRequest.status': ClassPaymentRequestStatus.CANCELLED,
              status: StudentPaymentRequestStatus.PAID,
              finalAmount: { $gt: 0 },
            },
          ],
        },
      },
      { $group: { _id: null, total: { $sum: '$discountAmount' } } },
    ]);
    return row?.total ?? 0;
  }

  // ==================== SỬA KHOẢN TỪNG EM (FIN-04) ====================

  /**
   * Ghi một lần sửa khoản của học sinh. Ghi có điều kiện theo trạng thái, số tiền và hạn vừa đọc:
   * gia đình vừa đóng hoặc admin khác vừa sửa thì không ghi đè.
   */
  async changeCharge(
    id: string,
    dto: ChangeChargeDto,
    adminId: string,
  ): Promise<ChargeChange> {
    const current = await this.editableCharge(id, dto);
    const { set, from, to } = this.chargeUpdate(current, dto);
    const adjustment: ChargeAdjustment = {
      action: dto.action,
      at: new Date(),
      by: new Types.ObjectId(adminId),
      from,
      to,
      reason: dto.reason,
    };
    const charge = await this.studentRequestModel.findOneAndUpdate(
      {
        _id: current._id,
        status: current.status,
        finalAmount: current.finalAmount,
        dueDate: current.dueDate ?? null,
      },
      { $set: set, $push: { adjustments: adjustment } },
      { new: true },
    );
    if (!charge) {
      // Báo đúng lý do (vừa đóng, vừa huỷ, vừa miễn); không có lý do nào thì là vừa bị sửa.
      await this.editableCharge(id, dto);
      throw chargeConflict('CHARGE_CHANGED');
    }
    // Lớp có thể vừa bị huỷ trong lúc bỏ miễn: khoản vừa mở lại phải huỷ theo.
    await this.finishRelease([charge._id]);
    return { charge, action: dto.action, from, to };
  }

  /** Khoản cho admin xem lại sau khi sửa, cùng hình dạng với danh sách theo lớp. */
  async getChargeForAdmin(id: Types.ObjectId): Promise<AdminPaymentRequest> {
    const charge = await this.studentRequestModel
      .findById(id)
      .select('+adjustments')
      .populate('studentId', 'name email studentCode')
      .populate('adjustments.by', 'name');
    return charge ? toAdminView(charge) : notFound();
  }

  private async editableCharge(
    id: string,
    { action, expectedAmount }: ChangeChargeDto,
  ): Promise<StudentPaymentRequestDocument> {
    assertRequestId(id);
    const charge = await this.studentRequestModel.findById(id);
    const classRequest =
      charge &&
      (await this.classRequestModel.findById(charge.classPaymentRequestId, {
        status: 1,
      }));
    if (!charge || !classRequest) notFound();

    const waived = charge.status === StudentPaymentRequestStatus.WAIVED;
    if (classRequest.status === ClassPaymentRequestStatus.PENDING_EXCEPTION) {
      throw chargeConflict('CHARGE_PENDING_EXCEPTION');
    }
    if (charge.status === StudentPaymentRequestStatus.PAID) {
      throw chargeConflict('CHARGE_ALREADY_PAID');
    }
    if (
      charge.status === StudentPaymentRequestStatus.CANCELLED ||
      classRequest.status === ClassPaymentRequestStatus.CANCELLED
    ) {
      throw chargeConflict('CHARGE_CANCELLED');
    }
    if (waived && action !== 'unwaive') throw chargeConflict('CHARGE_WAIVED');
    if (!waived && action === 'unwaive') {
      throw chargeConflict('CHARGE_NOT_WAIVED');
    }
    if (charge.finalAmount !== expectedAmount) {
      throw chargeConflict('CHARGE_CHANGED');
    }
    return charge;
  }

  private chargeUpdate(
    charge: StudentPaymentRequestDocument,
    dto: ChangeChargeDto,
  ): Pick<ChargeAdjustment, 'from' | 'to'> & {
    set: Partial<StudentPaymentRequest>;
  } {
    const amount = charge.finalAmount;
    switch (dto.action) {
      case 'waive':
        return {
          set: { status: StudentPaymentRequestStatus.WAIVED },
          from: amount,
          to: 0,
        };
      case 'unwaive':
        return {
          set: { status: StudentPaymentRequestStatus.PENDING },
          from: 0,
          to: amount,
        };
      case 'extend': {
        const dueDate = this.newDueDate(charge, dto.newDueDate ?? '');
        return { set: { dueDate }, from: charge.dueDate ?? null, to: dueDate };
      }
      case 'adjust': {
        const finalAmount = this.newAmount(charge, dto.newAmount);
        return {
          set: { finalAmount, adjusted: true },
          from: amount,
          to: finalAmount,
        };
      }
    }
  }

  private newAmount(
    { baseAmount, finalAmount }: StudentPaymentRequest,
    amount?: number,
  ): number {
    const invalid = (message: string) =>
      chargeInvalid('CHARGE_AMOUNT_INVALID', message);
    if (amount === 0) {
      throw invalid('Muốn em không phải đóng khoản này thì chọn Miễn');
    }
    if (!isValidPaymentAmount(amount) || amount > baseAmount) {
      throw invalid(
        `Số tiền mới phải là số nguyên từ ${formatVnd(MIN_PAYMENT_AMOUNT)} đến học phí gốc ${formatVnd(baseAmount)}`,
      );
    }
    if (amount === finalAmount) {
      throw invalid('Số tiền mới phải khác số đang phải đóng');
    }
    return amount;
  }

  private newDueDate({ dueDate }: StudentPaymentRequest, key: string): Date {
    const invalid = (message: string) =>
      chargeInvalid('CHARGE_DUE_DATE_INVALID', message);
    const isRealDate =
      /^\d{4}-\d{2}-\d{2}$/.test(key) &&
      !Number.isNaN(Date.parse(key)) &&
      addDaysToDateKey(key, 0) === key;
    if (!isRealDate) throw invalid('Hạn nộp mới không hợp lệ');
    if (key < vnDateKey(new Date())) {
      throw invalid('Hạn nộp mới phải từ hôm nay trở đi');
    }
    if (dueDate && vnDateKey(dueDate) === key) {
      throw invalid('Hạn nộp mới phải khác hạn hiện tại');
    }
    return new Date(key); // như lúc tạo khoản thu
  }

  // ==================== TÍNH LẠI HỌC BỔNG (FIN-13) ====================

  /**
   * Tính lại các khoản chưa đóng của một học sinh ở những kỳ mà học bổng vừa đổi. Khoản đã đóng
   * không bao giờ bị sửa. Ghi có điều kiện: khoản vừa được trả thì bỏ qua. Khoản đã gửi gia đình
   * không bị rút lại chờ duyệt dù lớp vượt trần, chỉ trả tên lớp để cảnh báo. Khoản admin đã sửa số
   * tiền (FIN-04) thì giữ nguyên và đếm vào `keptAdjusted`.
   * Chạy lại được: `checkedIds` và số liệu lớp gồm cả khoản mà lần trước đã đổi rồi dừng giữa chừng.
   */
  async repriceUnpaid(
    studentId: string,
    affects: (period: string) => boolean,
  ): Promise<{
    repriced: RepricedRequest[];
    checkedIds: string[];
    capExceededClasses: string[];
    keptAdjusted: number;
  }> {
    const nothing = {
      repriced: [],
      checkedIds: [],
      capExceededClasses: [],
      keptAdjusted: 0,
    };
    const student = await this.userModel.findById(studentId).lean();
    if (!student) return nothing;
    const unpaid = await this.studentRequestModel.find({
      studentId: { $in: idVariants(studentId) },
      status: { $in: CANCELLABLE_STUDENT_STATUSES },
    });
    const classRequests = await this.classRequestModel
      .find({
        _id: { $in: unpaid.map((r) => r.classPaymentRequestId) },
        status: { $ne: ClassPaymentRequestStatus.CANCELLED },
      })
      .lean();
    const classById = new Map(classRequests.map((c) => [String(c._id), c]));
    const discountOf = await this.discounts.forStudents([student]);

    const repriced: RepricedRequest[] = [];
    const checked: StudentPaymentRequestDocument[] = [];
    let keptAdjusted = 0;
    for (const request of unpaid) {
      const cls = classById.get(String(request.classPaymentRequestId));
      const period = cls && scholarshipPeriodOf(cls);
      if (!cls || !period || !affects(period)) continue;
      if (request.adjusted) {
        keptAdjusted++;
        continue;
      }
      checked.push(request);
      const { status, paidAt, ...pricing } = pricingOf(
        request.baseAmount,
        discountOf(studentId, period, request.baseAmount),
      );
      const free = status === StudentPaymentRequestStatus.PAID;
      const fields = Object.entries(pricing);
      const updated = await this.studentRequestModel.updateOne(
        {
          _id: request._id,
          status: request.status,
          finalAmount: request.finalAmount,
          adjusted: { $ne: true },
        },
        {
          $set: {
            ...Object.fromEntries(fields.filter(([, v]) => v !== undefined)),
            ...(free ? { status, paidAt } : {}),
          },
          $unset: Object.fromEntries(
            fields.filter(([, v]) => v === undefined).map(([k]) => [k, 1]),
          ),
        },
      );
      if (updated.matchedCount === 0) continue;
      if (pricing.finalAmount === request.finalAmount) continue;
      repriced.push({
        id: String(request._id),
        className: request.className,
        title: request.title,
        from: request.finalAmount,
        to: pricing.finalAmount,
        discountAmount: pricing.discountAmount,
        visibleToFamily: cls.status === ClassPaymentRequestStatus.ACTIVE,
      });
    }
    if (checked.length === 0) return { ...nothing, keptAdjusted };

    await this.recomputeClassTotals(checked.map((r) => r._id));
    const exceeded: string[] = await this.classRequestModel.distinct(
      'className',
      {
        _id: {
          $in: checked.map((r) => r.classPaymentRequestId),
        },
        'financialSnapshot.isCapExceeded': true,
      },
    );
    return {
      repriced,
      checkedIds: checked.map((r) => String(r._id)),
      capExceededClasses: exceeded,
      keptAdjusted,
    };
  }

  // ==================== STUDENT METHODS ====================

  /** Khoản thu của lớp mà gia đình không được thấy: đang chờ duyệt, hoặc chưa từng được duyệt. */
  private async hiddenFromFamily(
    requests: StudentPaymentRequestDocument[],
  ): Promise<Set<string>> {
    if (requests.length === 0) return new Set();
    const hidden = await this.classRequestModel
      .find(
        {
          _id: { $in: requests.map((r) => r.classPaymentRequestId) },
          $or: [
            { status: ClassPaymentRequestStatus.PENDING_EXCEPTION },
            { neverApproved: true },
          ],
        },
        { _id: 1 },
      )
      .lean();
    return new Set(hidden.map((c) => String(c._id)));
  }

  /** Bỏ khoản chờ duyệt và loại học bổng trước khi trả cho học sinh, phụ huynh. */
  private async forFamily(
    requests: StudentPaymentRequestDocument[],
  ): Promise<FamilyPaymentRequest[]> {
    const hidden = await this.hiddenFromFamily(requests);
    return requests
      .filter((r) => !hidden.has(String(r.classPaymentRequestId)))
      .map(toFamilyView);
  }

  async getStudentPaymentRequests(
    studentId: string,
    status?: StudentPaymentRequestStatus,
  ): Promise<FamilyPaymentRequest[]> {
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
    return this.forFamily(
      await this.studentRequestModel.find(query).sort({ dueDate: 1 }),
    );
  }

  async getAllStudentPaymentRequests(
    studentId: string,
  ): Promise<FamilyPaymentRequest[]> {
    return this.forFamily(
      await this.studentRequestModel
        .find({ studentId: new Types.ObjectId(studentId) })
        .sort({ createdAt: -1 }),
    );
  }

  /**
   * GET /payment-requests/:id (SEC-04): admin xem mọi yêu cầu; HS chỉ yêu cầu của mình;
   * PH chỉ yêu cầu của con (childrenIds + childEmail). GV và người khác: 404.
   * Không có và không được xem trả cùng một 404 để không lộ yêu cầu có tồn tại hay không.
   * Khoản chờ duyệt vượt trần cũng là 404 với HS, PH.
   */
  async getStudentPaymentRequestById(
    actor: Actor,
    id: string,
  ): Promise<FamilyPaymentRequest> {
    assertRequestId(id);
    const request = await this.studentRequestModel.findById(id);
    if (!request || !(await this.canViewStudentRequest(actor, request.studentId))) {
      notFound();
    }
    if (this.authz.isAdmin(actor)) return withOverdue(request);
    return (await this.forFamily([request]))[0] ?? notFound();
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
      requests: FamilyPaymentRequest[];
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

    const requests = await this.forFamily(
      await this.studentRequestModel
        .find({ studentId: { $in: children.flatMap((c) => idVariants(c._id)) } })
        .sort({ createdAt: -1 }),
    );
    const byStudent = new Map<string, FamilyPaymentRequest[]>();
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
   *
   * `receivedAmount`: số tiền thật nhận được. Học bổng có thể vừa đổi số phải trả khi link cũ đang
   * được trả (FIN-13): thiếu tiền thì không ghi khoản nào là đã đóng; thừa thì ghi đã đóng và trả
   * `overpaid`. Cả hai để PaymentsService gắn cờ đối soát. Khoản bị đổi số tiền đúng lúc đang ghi thì
   * chưa ghi đã đóng, tính vào `unsettled`.
   */
  async markAsPaid(
    requestIds: string[],
    paymentId: Types.ObjectId,
    {
      paidAt = new Date(),
      receivedAmount,
    }: { paidAt?: Date; receivedAmount?: number } = {},
  ): Promise<{ settled: number; unsettled: number; overpaid?: number }> {
    const objectIds = requestIds.map((id) => new Types.ObjectId(id));
    let payable: FilterQuery<StudentPaymentRequestDocument> = {
      _id: { $in: objectIds },
    };

    if (receivedAmount !== undefined) {
      const due = await this.findDueRequests(objectIds);
      // Chỉ ghi khoản còn đúng số tiền vừa đối chiếu với tiền nhận được.
      if (due.length > 0) {
        payable = {
          $or: due.map(({ _id, finalAmount }) => ({ _id, finalAmount })),
        };
      }
      if (due.reduce((sum, r) => sum + r.finalAmount, 0) > receivedAmount) {
        return { settled: 0, unsettled: requestIds.length };
      }
    }

    await this.studentRequestModel.updateMany(
      { ...payable, status: { $in: CANCELLABLE_STUDENT_STATUSES } },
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
      { status: 1, paymentId: 1, finalAmount: 1 },
    );
    const settled = after.filter(
      (r) =>
        r.status === StudentPaymentRequestStatus.PAID &&
        String(r.paymentId) === String(paymentId),
    );
    const settledAmount = settled.reduce((sum, r) => sum + r.finalAmount, 0);
    // Chỉ tính khoản có thật: khoản đã huỷ hoặc đã trả bằng giao dịch khác.
    const result = {
      settled: settled.length,
      unsettled: after.length - settled.length,
      ...(receivedAmount !== undefined &&
        settled.length > 0 && {
          overpaid: Math.max(receivedAmount - settledAmount, 0),
        }),
    };

    await this.recomputeClassTotals(objectIds);
    return result;
  }

  /** Tính lại số đã thu và ảnh chụp tài chính của các khoản thu lớp chứa những khoản HS này. */
  async recomputeClassTotals(
    studentRequestIds: Types.ObjectId[],
  ): Promise<void> {
    const requests = await this.studentRequestModel.find({
      _id: { $in: studentRequestIds },
    });

    await this.recomputeClassRequests([
      ...new Set(requests.map((r) => r.classPaymentRequestId.toString())),
    ]);
  }

  /** Như recomputeClassTotals, theo id khoản thu của lớp. */
  async recomputeClassRequests(classRequestIds: string[]): Promise<void> {
    for (const classRequestId of classRequestIds) {
      const all = await this.studentRequestModel.find({
        classPaymentRequestId: new Types.ObjectId(classRequestId),
      });
      const paidRequests = all.filter(
        (r) => r.status === StudentPaymentRequestStatus.PAID,
      );

      const totalCollected = paidRequests.reduce(
        (sum, r) => sum + r.finalAmount,
        0,
      );

      await this.classRequestModel.findByIdAndUpdate(classRequestId, {
        paidCount: paidRequests.length,
        totalCollected,
        waivedCount: all.filter(
          (r) => r.status === StudentPaymentRequestStatus.WAIVED,
        ).length,
        adjustmentTotal: all
          .filter(
            (r) =>
              r.adjusted &&
              r.status !== StudentPaymentRequestStatus.WAIVED &&
              r.status !== StudentPaymentRequestStatus.CANCELLED,
          )
          .reduce(
            (sum, r) =>
              sum + Math.max(r.baseAmount - r.discountAmount, 0) - r.finalAmount,
            0,
          ),
      });

      // Em rời lớp thì thôi tính. Cả khoản thu đã huỷ thì giữ sĩ số lúc huỷ.
      await this.classRequestModel.updateOne(
        {
          _id: classRequestId,
          status: { $ne: ClassPaymentRequestStatus.CANCELLED },
        },
        {
          totalStudents: all.filter(
            (r) => r.status !== StudentPaymentRequestStatus.CANCELLED,
          ).length,
        },
      );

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

  /**
   * Kiểm lại sau khi tạo link thanh toán: có khoản đã bị huỷ hoặc được miễn, hoặc tổng phải
   * trả không còn bằng số tiền của giao dịch.
   */
  async isPaymentStale(
    requestIds: Types.ObjectId[],
    amount: number,
  ): Promise<boolean> {
    const requests = await this.studentRequestModel
      .find({ _id: { $in: requestIds } }, { status: 1, finalAmount: 1 })
      .lean();
    return (
      requests.some(
        (r) =>
          r.status === StudentPaymentRequestStatus.CANCELLED ||
          r.status === StudentPaymentRequestStatus.WAIVED,
      ) ||
      requests.reduce((sum, r) => sum + r.finalAmount, 0) !== amount
    );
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
      throw chargeNotPayable(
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
      throw chargeNotPayable(
        'Yêu cầu học phí đang chờ duyệt ngoại lệ hoặc đã bị hủy, chưa thể thanh toán',
      );
    }

    const totalAmount = requests.reduce((sum, r) => sum + r.finalAmount, 0);

    return { requests, totalAmount };
  }

  private getFinancialInputs(
    dto: CreateClassPaymentRequestDto,
    settings: ScholarshipSettings,
  ): FinancialInputs {
    return {
      expectedCollectionRate: dto.expectedCollectionRate ?? 0.97,
      estimatedCost: dto.estimatedCost ?? 0,
      minProfitTarget: dto.minProfitTarget ?? 0,
      scholarshipCapPercent: dto.scholarshipCapPercent ?? settings.scholarshipCapPercent,
      capExceedPolicy: dto.capExceedPolicy ?? settings.capExceedPolicy,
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
    studentRequests: Array<{
      baseAmount: number;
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
    // Em vào giữa tháng có học phí gốc riêng (FIN-05).
    const listedRevenue = studentRequests.reduce(
      (sum, r) => sum + r.baseAmount,
      0,
    );
    const scholarshipDiscountTotal = studentRequests.reduce(
      (sum, r) => sum + r.discountAmount,
      0,
    );
    const scholarshipDiscountRatio =
      listedRevenue > 0 ? scholarshipDiscountTotal / listedRevenue : 0;
    // Khoản được miễn không còn phải thu. Trần học bổng vẫn tính trên học phí của cả lớp.
    const charged = studentRequests.filter(
      (r) => r.status !== StudentPaymentRequestStatus.WAIVED,
    );
    const chargedAmount = charged.reduce((sum, r) => sum + r.finalAmount, 0);
    const estimatedRevenue = chargedAmount * inputs.expectedCollectionRate;
    const projectedProfit = estimatedRevenue - inputs.estimatedCost;

    const discountCapAmount =
      listedRevenue -
      (inputs.estimatedCost + inputs.minProfitTarget) /
        Math.max(inputs.expectedCollectionRate, 0.01);

    const capByPercent =
      listedRevenue * (Math.max(0, inputs.scholarshipCapPercent) / 100);
    const effectiveCap = Math.max(0, Math.min(discountCapAmount, capByPercent));
    const isCapExceeded = scholarshipDiscountTotal > effectiveCap;

    const outstandingAmount = Math.max(chargedAmount - collectedRevenue, 0);
    const chargedListed = charged.reduce((sum, r) => sum + r.baseAmount, 0);
    const actualCollectionRate =
      chargedListed > 0
        ? collectedRevenue / chargedListed
        : Number(studentCount > 0); // cả lớp được miễn: không còn gì phải thu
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
      // Em đã rời lớp không còn trong số phải thu.
      ...(classRequest.status === ClassPaymentRequestStatus.CANCELLED
        ? {}
        : { status: { $ne: StudentPaymentRequestStatus.CANCELLED } }),
    });

    const collectedRevenue = students
      .filter((r) => r.status === StudentPaymentRequestStatus.PAID)
      .reduce((sum, r) => sum + r.finalAmount, 0);

    const overdueDebtAmount = students
      .filter((r) => isOverdueDebt(r))
      .reduce((sum, r) => sum + r.finalAmount, 0);

    const snapshot = this.buildFinancialSnapshot(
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
