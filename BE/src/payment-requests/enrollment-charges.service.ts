import { createHash } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { sameId } from '../common/authz';
import {
  ClassEntity,
  ClassDocument,
  ENROLLMENT_SOURCE,
  type ClassEnrollment,
  type MidTermFeePolicy,
} from '../classes/schemas/class.schema';
import {
  EnrollmentHistory,
  EnrollmentHistoryDocument,
} from '../classes/schemas/enrollment-history.schema';
import {
  type Lesson,
  type LessonClass,
  lessonsOf,
  loadLessonSessions,
} from '../leave-requests/leave-lessons';
import { PERIOD_PATTERN } from '../scholarships/scholarship-rules';
import { ScholarshipDiscountService } from '../scholarships/scholarship-discount.service';
import { Session, SessionDocument } from '../sessions/schemas/session.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import { isDuplicateKeyError } from '../utils/mongo-errors';
import { addDaysToDateKey, formatVnDate, vnDateKey } from '../utils/vn-time';
import { UNPAID_STATUSES, isOverdueDebt } from './overdue-debt';
import {
  PaymentRequestsService,
  chargeConflict,
  pricingOf,
  scholarshipPeriodOf,
} from './payment-requests.service';
import {
  ClassPaymentRequest,
  ClassPaymentRequestDocument,
  ClassPaymentRequestStatus,
} from './schemas/class-payment-request.schema';
import {
  type ChargeAdjustment,
  StudentPaymentRequest,
  StudentPaymentRequestDocument,
  StudentPaymentRequestStatus,
} from './schemas/student-payment-request.schema';

/** Em vào lớp sau hạn nộp của lớp thì có thêm bấy nhiêu ngày kể từ ngày vào. */
const LATE_JOIN_DAYS = 7;

export const LEAVE_ACTIONS = ['keep', 'by_sessions', 'cancel'] as const;
export type LeaveAction = (typeof LEAVE_ACTIONS)[number];

export interface LeaveChoice {
  studentPaymentRequestId: string;
  action: LeaveAction;
  expectedAmount?: number;
}

/** Lớp đọc bằng lean kèm `+enrollments +midTermFeePolicy`. */
export type FeeClass = LessonClass &
  Pick<ClassEntity, 'name' | 'subject'> & {
    studentIds?: unknown[];
    enrollments?: ClassEnrollment[];
    midTermFeePolicy?: MidTermFeePolicy;
  };

interface Joiner {
  studentId: string;
  joinedAt: Date;
  policy: MidTermFeePolicy;
}

export interface JoinCharge {
  classPaymentRequestId: string;
  title: string;
  periodKey: string | null;
  dueDate: Date | null;
  dueDateShifted: boolean;
  /** null với khoản không thu theo tháng. */
  remainingSessions: number | null;
  totalSessions: number | null;
  baseAmount: number;
  discountAmount: number;
  finalAmount: number;
  skipped: boolean;
}

export interface LeaveCharge {
  studentPaymentRequestId: string;
  title: string;
  periodKey: string | null;
  dueDate: Date | null;
  overdue: boolean;
  finalAmount: number;
  heldSessions: number;
  totalSessions: number;
  allowedActions: LeaveAction[];
  defaultAction: LeaveAction;
  amounts: Record<LeaveAction, number>;
  blockedReason: 'CASH_PENDING' | null;
}

/** Khoản chưa đóng lúc rời lớp, kèm phần chỉ dùng trong BE. */
export interface PlannedCharge {
  charge: StudentPaymentRequestDocument;
  view: LeaveCharge;
  /** Khoản của lớp đang chờ duyệt thì gia đình chưa thấy. */
  visibleToFamily: boolean;
}

export type AppliedCharge = PlannedCharge & { action: LeaveAction; at: Date };

const roundDown = (amount: number) => Math.floor(amount / 1000) * 1000;

const monthOf = ({ periodKey }: { periodKey?: string }) =>
  periodKey && PERIOD_PATTERN.test(periodKey) ? periodKey : null;

const lastDayOf = (month: string) => {
  const nextMonth = addDaysToDateKey(`${month}-01`, 31).slice(0, 7);
  return addDaysToDateKey(`${nextMonth}-01`, -1);
};

/** Khoản thu có áp dụng cho em vào lớp ngày này không. Khoản không theo tháng thì phải còn hạn. */
function coversJoinDay(request: ClassPaymentRequest, joinDay: string): boolean {
  const month = monthOf(request);
  if (month) return month >= joinDay.slice(0, 7);
  return !!request.dueDate && vnDateKey(request.dueDate) >= joinDay;
}

/** `_id` cố định theo khoản thu, em và số khoản đã huỷ trước đó: hai lần gọi cùng lúc ra cùng `_id`. */
const chargeIdOf = (requestId: unknown, studentId: string, nth: number) =>
  new Types.ObjectId(
    createHash('sha1')
      .update(`${String(requestId)}|${studentId}|${nth}`)
      .digest('hex')
      .slice(0, 24),
  );

export const enrollmentRowOf = (cls: FeeClass, studentId: string) =>
  cls.enrollments?.find((r) => sameId(r.studentId, studentId));

export const policyOf = (
  cls: FeeClass,
  row?: Pick<ClassEnrollment, 'feePolicy'>,
): MidTermFeePolicy => row?.feePolicy ?? cls.midTermFeePolicy ?? 'full';

/** FIN-05: khoản thu của một em khi vào hoặc rời lớp. Không đụng tới danh sách lớp hay giao dịch. */
@Injectable()
export class EnrollmentChargesService {
  constructor(
    @InjectModel(ClassPaymentRequest.name)
    private readonly classRequests: Model<ClassPaymentRequestDocument>,
    @InjectModel(StudentPaymentRequest.name)
    private readonly charges: Model<StudentPaymentRequestDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classes: Model<ClassDocument>,
    @InjectModel(Session.name)
    private readonly sessions: Model<SessionDocument>,
    @InjectModel(EnrollmentHistory.name)
    private readonly history: Model<EnrollmentHistoryDocument>,
    private readonly discounts: ScholarshipDiscountService,
    private readonly requests: PaymentRequestsService,
  ) {}

  // ==================== BUỔI HỌC ====================

  /** Buổi của lớp theo tháng, bỏ buổi đã huỷ và buổi chưa duyệt. */
  private async lessonsByMonth(
    cls: FeeClass,
    months: Array<string | null>,
  ): Promise<(month: string) => Lesson[]> {
    const keys = months.filter((m): m is string => m !== null).sort();
    if (keys.length === 0) return () => [];
    const from = `${keys[0]}-01`;
    const to = lastDayOf(keys[keys.length - 1]);
    const sessions = await loadLessonSessions(
      this.sessions,
      [cls._id],
      from,
      to,
    );
    const lessons = lessonsOf(cls, sessions, from, to).filter(
      (l) => !l.off && !l.unapproved,
    );
    return (month) =>
      lessons.filter((l) => vnDateKey(l.startTime).startsWith(month));
  }

  // ==================== VÀO LỚP ====================

  /** Các khoản sẽ tạo cho một em nếu vào lớp lúc này. Không ghi gì. */
  async previewJoin(
    cls: FeeClass,
    studentId: string,
    policy: MidTermFeePolicy,
  ): Promise<JoinCharge[]> {
    const joiner = { studentId, joinedAt: new Date(), policy };
    const requests = await this.activeRequests(cls);
    const existing = await this.countCharges(requests, [studentId]);
    const quoteOf = await this.quoter(cls, requests, [joiner]);
    return requests
      .filter(
        (r) =>
          coversJoinDay(r, vnDateKey(joiner.joinedAt)) &&
          !existing(r._id, studentId).live,
      )
      .map((r) => quoteOf(r, joiner).view);
  }

  /**
   * Tạo khoản thu cho các em vừa vào lớp, rồi trả các khoản mỗi em có từ lần vào này. Gọi lại hoặc
   * gọi song song không tạo trùng. Em rời lớp đúng lúc đang tạo thì khoản vừa tạo bị huỷ.
   */
  async createForJoiners(
    cls: FeeClass,
    joiners: Joiner[],
    only?: ClassPaymentRequestDocument[],
  ): Promise<Map<string, StudentPaymentRequestDocument[]>> {
    const result = new Map<string, StudentPaymentRequestDocument[]>(
      joiners.map((j) => [j.studentId, []]),
    );
    const requests = only ?? (await this.activeRequests(cls));
    if (requests.length === 0 || joiners.length === 0) return result;

    const ids = joiners.map((j) => j.studentId);
    const [existing, quoteOf, students] = await Promise.all([
      this.countCharges(requests, ids),
      this.quoter(cls, requests, joiners),
      this.users
        .find({ _id: { $in: ids } }, { name: 1, studentCode: 1 })
        .lean(),
    ]);
    const studentOf = new Map(students.map((s) => [String(s._id), s]));
    const rows = requests.flatMap((request) =>
      joiners.flatMap((joiner) => {
        const student = studentOf.get(joiner.studentId);
        const { live, count } = existing(request._id, joiner.studentId);
        if (!student || live) return [];
        if (!coversJoinDay(request, vnDateKey(joiner.joinedAt))) return [];
        const { view, pricing } = quoteOf(request, joiner);
        if (view.skipped) return [];
        return [
          {
            _id: chargeIdOf(request._id, joiner.studentId, count),
            classPaymentRequestId: request._id,
            classId: cls._id,
            studentId: student._id,
            studentName: student.name,
            studentCode: student.studentCode,
            className: request.className,
            classSubject: request.classSubject,
            title: request.title,
            description: request.description,
            dueDate: view.dueDate ?? undefined,
            baseAmount: view.baseAmount,
            ...pricing,
          },
        ];
      }),
    );
    if (rows.length > 0) {
      try {
        await this.charges.insertMany(rows, { ordered: false });
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
      }
    }

    await this.cancelForGone(cls._id, requests, joiners);
    await this.requests.recomputeClassRequests(
      requests.map((r) => String(r._id)),
    );
    const created = await this.charges
      .find({
        classPaymentRequestId: { $in: requests.map((r) => r._id) },
        studentId: { $in: ids.map((id) => new Types.ObjectId(id)) },
        status: { $ne: StudentPaymentRequestStatus.CANCELLED },
      })
      .sort({ dueDate: 1 });
    for (const charge of created) {
      const joiner = joiners.find((j) => sameId(j.studentId, charge.studentId));
      const { createdAt } = charge as unknown as { createdAt: Date };
      if (joiner && createdAt >= joiner.joinedAt) {
        result.get(joiner.studentId)!.push(charge);
      }
    }
    return result;
  }

  /**
   * Khoản thu chờ duyệt ngoại lệ không tạo cho em vào sau, nên lúc duyệt phải thêm các em đó. Gọi
   * cả trước và sau khi đổi trạng thái: em vào đúng lúc đang duyệt vẫn có khoản.
   */
  async addLateJoiners(
    requestId: string,
    status: ClassPaymentRequestStatus,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(requestId)) return;
    const request = await this.classRequests.findOne({
      _id: requestId,
      status,
    });
    const cls =
      request &&
      (await this.classes
        .findById(request.classId)
        .select('+enrollments +midTermFeePolicy')
        .lean<FeeClass>());
    if (!request || !cls) return;
    const { createdAt } = request as unknown as { createdAt: Date };
    const joiners = (cls.enrollments ?? [])
      .filter(
        (row) =>
          row.enrolledAtSource === ENROLLMENT_SOURCE.Exact &&
          row.enrolledAt > createdAt &&
          cls.studentIds?.some((id) => sameId(id, row.studentId)),
      )
      .map((row) => ({
        studentId: String(row.studentId),
        joinedAt: row.enrolledAt,
        policy: policyOf(cls, row),
      }));
    await this.createForJoiners(cls, joiners, [request]);
  }

  private activeRequests(cls: FeeClass) {
    return this.classRequests
      .find({ classId: cls._id, status: ClassPaymentRequestStatus.ACTIVE })
      .sort({ periodKey: 1, _id: 1 })
      .exec();
  }

  private async countCharges(
    requests: ClassPaymentRequestDocument[],
    studentIds: string[],
  ) {
    const rows = await this.charges
      .find(
        {
          classPaymentRequestId: { $in: requests.map((r) => r._id) },
          studentId: { $in: studentIds.map((id) => new Types.ObjectId(id)) },
        },
        { classPaymentRequestId: 1, studentId: 1, status: 1 },
      )
      .lean();
    const byPair = new Map<string, { live: boolean; count: number }>();
    for (const row of rows) {
      const key = `${String(row.classPaymentRequestId)}|${String(row.studentId)}`;
      const seen = byPair.get(key) ?? { live: false, count: 0 };
      byPair.set(key, {
        live: seen.live || row.status !== StudentPaymentRequestStatus.CANCELLED,
        count: seen.count + 1,
      });
    }
    return (requestId: unknown, studentId: string) =>
      byPair.get(`${String(requestId)}|${studentId}`) ?? {
        live: false,
        count: 0,
      };
  }

  private async quoter(
    cls: FeeClass,
    requests: ClassPaymentRequestDocument[],
    joiners: Joiner[],
  ) {
    const students = await this.users
      .find({ _id: { $in: joiners.map((j) => j.studentId) } })
      .lean();
    const [discountOf, lessonsIn] = await Promise.all([
      this.discounts.forStudents(students),
      this.lessonsByMonth(cls, requests.map(monthOf)),
    ]);
    const today = vnDateKey(new Date());

    return (
      request: ClassPaymentRequestDocument,
      { studentId, joinedAt, policy }: Joiner,
    ) => {
      const joinDay = vnDateKey(joinedAt);
      const month = monthOf(request);
      const lessons = month ? lessonsIn(month) : [];
      const total = lessons.length;
      const remaining = lessons.filter(
        (l) => vnDateKey(l.startTime) >= joinDay,
      ).length;

      // Cách tính của lớp chỉ áp dụng cho tháng đang học.
      const isJoinMonth = month === joinDay.slice(0, 7);
      const none = isJoinMonth && policy === 'none';
      const prorated =
        isJoinMonth && policy === 'by_remaining_sessions' && total > 0;
      const baseAmount = none
        ? 0
        : prorated
          ? roundDown((request.amount * remaining) / total)
          : request.amount;
      const pricing = pricingOf(
        baseAmount,
        baseAmount > 0
          ? discountOf(studentId, scholarshipPeriodOf(request), baseAmount)
          : null,
      );

      const late = !!request.dueDate && vnDateKey(request.dueDate) < today;
      const newDue = [joinDay, today]
        .map((day) => addDaysToDateKey(day, LATE_JOIN_DAYS))
        .find((day) => day >= today)!;
      const view: JoinCharge = {
        classPaymentRequestId: String(request._id),
        title: request.title,
        periodKey: request.periodKey ?? null,
        dueDate: late ? new Date(newDue) : (request.dueDate ?? null),
        dueDateShifted: late,
        remainingSessions: month ? remaining : null,
        totalSessions: month ? total : null,
        baseAmount,
        discountAmount: pricing.discountAmount,
        finalAmount: pricing.finalAmount,
        skipped: baseAmount === 0,
      };
      return { view, pricing };
    };
  }

  /** Em bị gỡ khỏi lớp trong lúc đang tạo khoản: huỷ phần vừa tạo. */
  private async cancelForGone(
    classId: Types.ObjectId,
    requests: ClassPaymentRequestDocument[],
    joiners: Joiner[],
  ): Promise<void> {
    const cls = await this.classes.findById(classId, { studentIds: 1 }).lean();
    const members = new Set((cls?.studentIds ?? []).map(String));
    for (const { studentId, joinedAt } of joiners) {
      if (members.has(studentId)) continue;
      await this.cancelCreatedSince(
        { classPaymentRequestId: { $in: requests.map((r) => r._id) } },
        studentId,
        joinedAt,
      );
    }
  }

  /** Huỷ khoản chưa đóng tạo ra từ lần vào lớp này. Trả mọi khoản đã huỷ để đóng giao dịch. */
  async undoJoin(
    classId: string,
    studentId: string,
    joinedAt: Date,
  ): Promise<string[]> {
    const ids = await this.cancelCreatedSince(
      { classId: new Types.ObjectId(classId) },
      studentId,
      joinedAt,
    );
    await this.requests.recomputeClassTotals(
      ids.map((id) => new Types.ObjectId(id)),
    );
    return ids;
  }

  private async cancelCreatedSince(
    scope: FilterQuery<StudentPaymentRequestDocument>,
    studentId: string,
    joinedAt: Date,
  ): Promise<string[]> {
    const created = {
      ...scope,
      studentId: new Types.ObjectId(studentId),
      createdAt: { $gte: joinedAt },
    };
    await this.charges.updateMany(
      {
        ...created,
        $or: [
          { status: { $in: UNPAID_STATUSES } },
          // Học bổng 100%: không có tiền nào đã nhận.
          {
            status: StudentPaymentRequestStatus.PAID,
            finalAmount: 0,
            paymentId: null,
          },
        ],
      },
      {
        $set: {
          status: StudentPaymentRequestStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelReason: 'Chưa vào lớp',
        },
        $unset: { paidAt: 1 },
      },
    );
    const cancelled = await this.charges
      .find(
        { ...created, status: StudentPaymentRequestStatus.CANCELLED },
        { _id: 1 },
      )
      .lean();
    return cancelled.map((c) => String(c._id));
  }

  // ==================== RỜI LỚP ====================

  /** Mọi khoản của em ở lớp này, kể cả đã đóng, đã huỷ. */
  async chargeIds(classId: string, studentId: string): Promise<string[]> {
    const rows = await this.charges
      .find(
        {
          classId: new Types.ObjectId(classId),
          studentId: new Types.ObjectId(studentId),
        },
        { _id: 1 },
      )
      .lean();
    return rows.map((r) => String(r._id));
  }

  /** Mọi khoản này có phải của em, ở các lớp em đã rời không. */
  async allFromLeftClasses(
    chargeIds: string[],
    studentId: string,
    currentClassIds: Types.ObjectId[],
  ): Promise<boolean> {
    const ids = [...new Set(chargeIds.map((id) => id.toLowerCase()))];
    const found = await this.charges.countDocuments({
      _id: { $in: ids },
      studentId: new Types.ObjectId(studentId),
      classId: { $nin: currentClassIds },
    });
    return found === ids.length;
  }

  /** Tính lại số của các khoản thu lớp chứa những khoản này. */
  recompute(chargeIds: string[]): Promise<void> {
    return this.requests.recomputeClassTotals(
      chargeIds.map((id) => new Types.ObjectId(id)),
    );
  }

  /** Khoản chưa đóng của em ở lớp và các cách xử lý nếu rời lớp ngày `leftDay`. Không ghi gì. */
  async planLeave(
    cls: FeeClass,
    studentId: string,
    leftDay: string,
  ): Promise<PlannedCharge[]> {
    const unpaid = await this.charges
      .find({
        classId: cls._id,
        studentId: new Types.ObjectId(studentId),
        status: { $in: UNPAID_STATUSES },
      })
      .sort({ dueDate: 1, _id: 1 });
    if (unpaid.length === 0) return [];
    const [requests, past, student] = await Promise.all([
      this.classRequests.find({
        _id: { $in: unpaid.map((c) => c.classPaymentRequestId) },
        status: { $ne: ClassPaymentRequestStatus.CANCELLED },
      }),
      this.history
        .find({
          classId: cls._id,
          studentId: new Types.ObjectId(studentId),
        })
        .lean(),
      this.users.findById(studentId).lean(),
    ]);
    const requestOf = new Map(requests.map((r) => [String(r._id), r]));
    const [discountOf, lessonsIn] = await Promise.all([
      this.discounts.forStudents(student ? [student] : []),
      this.lessonsByMonth(cls, requests.map(monthOf)),
    ]);

    // Em có thể đã học, rời rồi vào lại: tính cả các lần học trước.
    const now = new Date();
    const joinedAt = enrollmentRowOf(cls, studentId)?.enrolledAt;
    const stints = [
      { from: joinedAt ? vnDateKey(joinedAt) : '', to: leftDay },
      // Dòng của lần học này là lần rời lớp trước bị dừng giữa chừng.
      ...past
        .filter((p) => +(p.joinedAt ?? 0) !== +(joinedAt ?? 0))
        .map((p) => ({
          from: p.joinedAt ? vnDateKey(p.joinedAt) : '',
          to: vnDateKey(p.leftAt),
        })),
    ];
    const attended = ({ startTime }: Lesson) => {
      const day = vnDateKey(startTime);
      return (
        startTime <= now && stints.some((s) => s.from <= day && day <= s.to)
      );
    };
    const leftMonth = leftDay.slice(0, 7);

    return unpaid.flatMap((charge): PlannedCharge[] => {
      const request = requestOf.get(String(charge.classPaymentRequestId));
      if (!request) return [];
      const month = monthOf(request);
      const lessons = month ? lessonsIn(month) : [];
      const total = lessons.length;
      const held = lessons.filter(attended).length;
      const uncounted = !month || (total === 0 && month <= leftMonth);
      const allowedActions: LeaveAction[] = uncounted
        ? ['keep', 'cancel']
        : held === 0
          ? ['cancel']
          : month < leftMonth
            ? ['keep', 'cancel']
            : ['keep', 'by_sessions', 'cancel'];

      const keep = charge.finalAmount;
      let bySessions = keep;
      if (total > 0) {
        const base = roundDown((request.amount * held) / total);
        const discount = discountOf(
          studentId,
          scholarshipPeriodOf(request),
          base,
        );
        bySessions = Math.min(pricingOf(base, discount).finalAmount, keep);
      }
      return [
        {
          charge,
          visibleToFamily: request.status === ClassPaymentRequestStatus.ACTIVE,
          view: {
            studentPaymentRequestId: String(charge._id),
            title: charge.title,
            periodKey: request.periodKey ?? null,
            dueDate: charge.dueDate ?? null,
            overdue: isOverdueDebt(charge, now),
            finalAmount: keep,
            heldSessions: held,
            totalSessions: total,
            allowedActions,
            defaultAction: allowedActions[0],
            amounts: { keep, by_sessions: bySessions, cancel: 0 },
            blockedReason: null,
          },
        },
      ];
    });
  }

  /** Gắn lựa chọn của admin vào từng khoản; khoản không nêu thì theo mặc định. */
  resolveChoices(
    plan: PlannedCharge[],
    choices: LeaveChoice[] = [],
  ): Array<PlannedCharge & { action: LeaveAction }> {
    const chosen = new Map(
      choices.map((c) => [c.studentPaymentRequestId.toLowerCase(), c]),
    );
    const resolved = plan.map((item) => {
      const { studentPaymentRequestId, allowedActions, defaultAction } =
        item.view;
      const choice = chosen.get(studentPaymentRequestId);
      chosen.delete(studentPaymentRequestId);
      if (!choice) return { ...item, action: defaultAction };
      if (
        choice.expectedAmount != null &&
        choice.expectedAmount !== item.view.finalAmount
      ) {
        throw chargeConflict('CHARGE_CHANGED');
      }
      if (!allowedActions.includes(choice.action)) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'CHARGE_ACTION_INVALID',
          message: `Không áp dụng được cách xử lý này cho khoản "${item.view.title}". Tải lại để xem các cách được chọn.`,
        });
      }
      return { ...item, action: choice.action };
    });
    // Khoản admin thấy lúc xem trước mà giờ không còn chờ đóng.
    if (chosen.size > 0) throw chargeConflict('CHARGE_CHANGED');
    return resolved;
  }

  /**
   * Ghi các lựa chọn. Ghi có điều kiện theo trạng thái và số tiền vừa đọc: một khoản vừa được đóng
   * hoặc vừa bị sửa thì trả lại các khoản đã ghi và báo CHARGE_CHANGED.
   */
  async applyLeave(
    items: Array<PlannedCharge & { action: LeaveAction }>,
    leftDay: string,
    adminId?: string,
  ): Promise<AppliedCharge[]> {
    const at = new Date();
    const applied: AppliedCharge[] = [];
    try {
      for (const item of items) {
        const { charge, view, action } = item;
        const unchanged = {
          _id: charge._id,
          status: charge.status,
          finalAmount: charge.finalAmount,
        };
        const to = view.amounts[action];
        if (
          action === 'keep' ||
          (action !== 'cancel' && to === view.finalAmount)
        ) {
          if (!(await this.charges.exists(unchanged))) {
            throw chargeConflict('CHARGE_CHANGED');
          }
          continue;
        }
        const by = adminId ? new Types.ObjectId(adminId) : undefined;
        const left = `Rời lớp ${formatVnDate(leftDay)}`;
        const adjustment = {
          action: 'adjust',
          at,
          by,
          from: view.finalAmount,
          to,
          reason:
            action === 'cancel'
              ? `${left}: huỷ khoản thu`
              : `${left}: tính theo ${view.heldSessions}/${view.totalSessions} buổi đã học`,
        } as ChargeAdjustment;
        const updated = await this.charges.updateOne(unchanged, {
          $set:
            action === 'cancel'
              ? {
                  status: StudentPaymentRequestStatus.CANCELLED,
                  cancelledAt: at,
                  cancelReason: left,
                  ...(by ? { cancelledBy: by } : {}),
                }
              : {
                  finalAmount: to,
                  adjusted: true,
                  ...(to === 0
                    ? { status: StudentPaymentRequestStatus.PAID, paidAt: at }
                    : {}),
                },
          $push: { adjustments: adjustment },
        });
        if (updated.matchedCount === 0) throw chargeConflict('CHARGE_CHANGED');
        applied.push({ ...item, at });
      }
    } catch (error) {
      await this.revertLeave(applied);
      throw error;
    }
    return applied;
  }

  /** Trả khoản về như trước khi rời lớp. Chỉ trả khoản còn đúng như lần ghi này. */
  async revertLeave(applied: AppliedCharge[]): Promise<void> {
    for (const { charge, view, action, at } of applied) {
      const cancelled = action === 'cancel';
      await this.charges.updateOne(
        {
          _id: charge._id,
          paymentId: charge.paymentId ?? null,
          'adjustments.at': at,
          ...(cancelled
            ? { status: StudentPaymentRequestStatus.CANCELLED }
            : { finalAmount: view.amounts[action] }),
        },
        {
          $set: {
            status: charge.status,
            finalAmount: charge.finalAmount,
            adjusted: charge.adjusted,
          },
          $unset: {
            cancelledAt: 1,
            cancelReason: 1,
            cancelledBy: 1,
            paidAt: 1,
          },
          $pull: { adjustments: { at } },
        },
      );
    }
    await this.requests.finishRelease(applied.map((a) => a.charge._id));
  }
}

export const cashPending = () =>
  new ConflictException({
    statusCode: 409,
    code: 'CHARGE_CASH_PENDING',
    message:
      'Có khoản đang chờ xác nhận tiền mặt. Xác nhận hoặc huỷ yêu cầu đó trước rồi mới cho rời lớp.',
  });
