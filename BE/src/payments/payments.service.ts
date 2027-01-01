import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types, UpdateQuery } from 'mongoose';
import {
  Payment,
  PaymentDocument,
  PaymentMethod,
  PaymentStatus,
} from './schemas/payment.schema';
import {
  PaymentTransaction,
  PaymentTransactionDocument,
  TransactionType,
} from './schemas/payment-transaction.schema';
import type { ChangeChargeDto } from '../payment-requests/dto/change-charge.dto';
import {
  type AdminPaymentRequest,
  PaymentRequestsService,
  type RepricedRequest,
  alreadyCancelled,
} from '../payment-requests/payment-requests.service';
import {
  TuitionNoticesService,
  tuitionLink,
} from '../payment-requests/tuition-notices.service';
import { DEFAULT_REJECT_REASON } from '../payment-requests/dto/reject-exception.dto';
import type {
  ClassPaymentRequest,
  ClassPaymentRequestDocument,
} from '../payment-requests/schemas/class-payment-request.schema';
import {
  CreatePaymentDto,
  ConfirmCashPaymentDto,
  ResolveReconciliationDto,
} from './dto/payment.dto';
import { User, UserDocument } from '../users/schemas/user.schema';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema';
import { PaymentGatewayFactory } from './gateways/gateway.factory';
import { PayosGateway, PayosWebhook } from './gateways/payos.gateway';
import type { PaymentResult } from './gateways/payment.gateway';
import { ReceiptNumbersService } from './receipts/receipt-numbers.service';
import { ListMyPaymentsDto } from './dto/list-my-payments.dto';
import { ListAllPaymentsDto } from './dto/list-all-payments.dto';
import { Page, paginate } from '../common/pagination/page-query';
import { searchIn } from '../common/pagination/search';
import { inBranch } from '../utils/branch-id';
import { VnDateRange, vnDateRangeFilter } from '../common/vn-date-range';
import { ChatGateway } from '../chat/chat.gateway';
import { UserRole } from '../common/enums/role.enum';
import { AccessPolicyService } from '../common/authz/access-policy.service';
import { ActorSource, toActor } from '../common/authz/actor';
import { sameId, toIdString } from '../common/authz/id.util';
import { NotificationsService } from '../notifications/notifications.service';
import { findStudentParentRecipients } from '../notifications/student-parent-recipients';
import { formatVnd } from '../utils/format-vnd';
import { RevenueService, RevenueByMethod } from '../finance/revenue.service';

interface PayosReturnQuery {
  orderCode?: string;
  [key: string]: string | undefined;
}

/** Người đang gọi API (lấy từ JWT). */
export interface PaymentActor {
  _id: Types.ObjectId | string;
  role: string;
}

/** Các trạng thái "đang mở" của một giao dịch (chưa kết thúc). */
const OPEN_STATUSES = [
  PaymentStatus.INIT,
  PaymentStatus.PENDING,
  PaymentStatus.PENDING_CASH,
];

/** Trang quay về chỉ hỏi lại PayOS cho giao dịch tạo trong 24 giờ gần nhất. */
const RETURN_LOOKUP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Số lần thử lại khi mã đơn PayOS bị trùng (E11000). */
const ORDER_CODE_MAX_ATTEMPTS = 3;

/** Lỗi MongoDB trùng khoá unique (E11000) trên đúng field cần kiểm. */
function isDuplicateKeyError(error: unknown, field: string): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as {
    code?: number;
    keyPattern?: Record<string, unknown>;
    keyValue?: Record<string, unknown>;
    message?: string;
  };
  if (e.code !== 11000) return false;
  return Boolean(
    (e.keyPattern && field in e.keyPattern) ||
    (e.keyValue && field in e.keyValue) ||
    e.message?.includes(field),
  );
}

/** Tách mã đơn hàng PayOS từ chuỗi 'PAYOS_<số>'. Trả null nếu không hợp lệ. */
function parsePayosOrderCode(ref?: string | null): number | null {
  if (!ref) return null;
  const match = /^PAYOS_(\d{1,16})$/.exec(ref);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** Giờ PayOS gửi ("2026-12-22 10:00:00") là giờ VN, không theo múi giờ của máy chủ. */
function payosTime(value?: string): Date {
  const text = value?.trim() ?? '';
  const time = new Date(
    /^\d{4}-\d{2}-\d{2}[ T][\d:.]+$/.test(text)
      ? `${text.replace(' ', 'T')}+07:00`
      : text,
  );
  return Number.isNaN(time.getTime()) ? new Date() : time;
}

/** Giao dịch thành công cùng khoản phí, chỉ các trường cần để chọn giao dịch "chính". */
interface SiblingPayment {
  _id: Types.ObjectId;
  amount: number;
  refundedAmount?: number;
  needsReconciliation?: boolean;
  reconciliationResolvedAt?: Date;
}

const sumFinalAmount = (requests: Array<{ finalAmount: number }>): number =>
  requests.reduce((sum, r) => sum + r.finalAmount, 0);

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectModel(Payment.name) private paymentModel: Model<PaymentDocument>,
    @InjectModel(PaymentTransaction.name)
    private transactionModel: Model<PaymentTransactionDocument>,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(Branch.name) private branchModel: Model<BranchDocument>,
    private paymentRequestsService: PaymentRequestsService,
    private gatewayFactory: PaymentGatewayFactory,
    private chatGateway: ChatGateway,
    private payosGateway: PayosGateway,
    private readonly authz: AccessPolicyService,
    private readonly notifications: NotificationsService,
    private readonly revenueService: RevenueService,
    private readonly tuitionNotices: TuitionNoticesService,
    private readonly receiptNumbers: ReceiptNumbersService,
  ) {}

  // ==================== OWNERSHIP HELPERS ====================

  /**
   * Danh sách id học sinh mà phụ huynh được quyền thao tác.
   * Dùng chung luật của AccessPolicyService (SEC-04): childrenIds do admin đặt
   * + học sinh có email = childEmail. Không ghép theo tên/SĐT.
   */
  async getChildIdsOfParent(parentId: string): Promise<Set<string>> {
    if (!Types.ObjectId.isValid(parentId)) return new Set<string>();

    const parent = await this.userModel.findById(parentId).lean();
    if (!parent) return new Set<string>();

    const actor = toActor({
      ...parent,
      _id: parentId,
      role: UserRole.Parent,
    } as ActorSource);
    return new Set(await this.authz.getChildIds(actor));
  }

  /** Người gọi có được xem giao dịch này không. */
  private async canAccessPayment(
    payment: Pick<Payment, 'paidBy' | 'studentId'>,
    actor: PaymentActor,
  ): Promise<boolean> {
    if (actor.role === UserRole.Admin) return true;

    if (sameId(actor._id, payment.paidBy) || sameId(actor._id, payment.studentId)) {
      return true;
    }

    const studentId = toIdString(payment.studentId);
    if (actor.role === UserRole.Parent && studentId) {
      const children = await this.getChildIdsOfParent(String(actor._id));
      return children.has(studentId);
    }

    return false;
  }

  // ==================== CREATE PAYMENT ====================

  async createPayment(
    dto: CreatePaymentDto,
    userId: string,
    userRole: string,
    ipAddr: string,
  ): Promise<{
    paymentId: string;
    paymentUrl?: string;
    checkoutUrl?: string;
    vnpTxnRef?: string;
    message?: string;
  }> {
    // 0. Cổng giả chỉ dùng được khi bật rõ ràng ở môi trường dev
    if (
      dto.method === PaymentMethod.FAKE &&
      !PaymentGatewayFactory.isFakeEnabled()
    ) {
      throw new BadRequestException('Phương thức thanh toán không hợp lệ');
    }

    // 1. Xác định studentId. Phụ huynh chỉ được thanh toán cho con mình.
    let studentId = userId;
    if (userRole === UserRole.Parent && dto.studentId) {
      const children = await this.getChildIdsOfParent(userId);
      if (!children.has(toIdString(dto.studentId) ?? '')) {
        throw new ForbiddenException(
          'Bạn chỉ có thể thanh toán cho học sinh được liên kết với tài khoản',
        );
      }
      studentId = dto.studentId;
    }

    // 2. Validate requests
    const { requests, totalAmount } =
      await this.paymentRequestsService.validateRequestsForPayment(
        dto.requestIds,
        studentId,
      );

    if (totalAmount <= 0) {
      throw new BadRequestException('Tổng số tiền phải lớn hơn 0');
    }
    // So trước bước 2b: lệch tiền thì không được huỷ giao dịch đang mở.
    this.assertExpectedAmount(dto.expectedAmount, totalAmount);

    // 2b. Mỗi khoản phí chỉ có tối đa 1 giao dịch đang mở
    await this.supersedeOpenPayments(dto.requestIds);

    // 3. Fetch student để lấy branchId snapshot
    const student = await this.userModel.findById(studentId).lean();
    if (!student) {
      throw new NotFoundException('Không tìm thấy học sinh');
    }

    // Fetch branch để lấy branchName
    let branchId: Types.ObjectId | null = null;
    let branchName: string | null = null;
    if (student.branchId) {
      const branch = await this.branchModel.findById(student.branchId).lean();
      if (branch) {
        branchId = new Types.ObjectId(student.branchId);
        branchName = branch.name;
      }
    }

    // Snapshot subject names from requests
    const subjects = requests
      .map((request) => request.classSubject)
      .filter((subject): subject is string => Boolean(subject));
    const subjectName = [...new Set(subjects)].join(', ');

    // 4. Tạo payment record
    const isCash = dto.method === PaymentMethod.CASH;
    const initialStatus = isCash
      ? PaymentStatus.PENDING_CASH
      : PaymentStatus.PENDING;

    const payment = new this.paymentModel({
      requestIds: dto.requestIds.map((id) => new Types.ObjectId(id)),
      paidBy: new Types.ObjectId(userId),
      studentId: new Types.ObjectId(studentId),
      amount: totalAmount,
      method: dto.method,
      status: initialStatus,
      branchId: branchId ? new Types.ObjectId(branchId) : null,
      branchName: branchName,
      subjectName: subjectName || undefined,
      returnPlatform: dto.platform === 'mobile' ? 'mobile' : 'web',
      receiptItems: requests.map((request) => ({
        title: request.title,
        className: request.className,
        amount: request.finalAmount,
      })),
    });

    // 5. Gateway Factory Logic
    const gateway = this.gatewayFactory.getByMethod(dto.method);

    if (!gateway && !isCash) {
      throw new BadRequestException('Phương thức thanh toán không hợp lệ');
    }

    const orderInfo = `Thanh toan hoc phi - ${requests.length} yeu cau`;

    if (gateway && dto.method === PaymentMethod.PAYOS) {
      // Giữ chỗ mã đơn hàng trong DB (unique index) TRƯỚC khi tạo link PayOS,
      // để link PayOS luôn khớp đúng 1 giao dịch trong hệ thống.
      const orderCode = await this.reservePayosOrderCode(payment);

      let result: PaymentResult;
      try {
        result = await gateway.createPayment({
          orderId: (payment._id as Types.ObjectId).toString(),
          amount: totalAmount,
          orderInfo,
          ipAddr,
          requestIds: dto.requestIds,
          orderCode,
        });
      } catch (error) {
        await this.paymentModel.updateOne(
          { _id: payment._id, status: PaymentStatus.PENDING },
          {
            $set: {
              status: PaymentStatus.FAILED,
              failReason: 'Không tạo được link PayOS',
            },
          },
        );
        this.logger.error(
          `Tạo link PayOS thất bại cho ${orderCode}: ${(error as Error).message}`,
        );
        if (error instanceof HttpException) throw error;
        throw new ServiceUnavailableException(
          'Không kết nối được cổng thanh toán, vui lòng thử lại sau',
        );
      }

      await this.logTransaction(
        payment._id as Types.ObjectId,
        TransactionType.CREATE,
        { ...result, amount: totalAmount, requestIds: dto.requestIds },
        `Created ${dto.method} payment`,
      );
      await this.assertStillPayable(payment, dto.expectedAmount, orderCode);

      return {
        paymentId: (payment._id as Types.ObjectId).toString(),
        ...result,
      };
    }

    if (gateway) {
      // FAKE (chỉ dev)
      const result = await gateway.createPayment({
        orderId: (payment._id as Types.ObjectId).toString(),
        amount: totalAmount,
        orderInfo,
        ipAddr,
        requestIds: dto.requestIds,
      });

      payment.vnpTxnRef = result.vnpTxnRef;
      await payment.save();

      await this.logTransaction(
        payment._id as Types.ObjectId,
        TransactionType.CREATE,
        { ...result, amount: totalAmount, requestIds: dto.requestIds },
        `Created ${dto.method} payment`,
      );
      await this.assertStillPayable(payment, dto.expectedAmount);

      return {
        paymentId: (payment._id as Types.ObjectId).toString(),
        ...result,
      };
    } else {
      // CASH (Gateway is null)
      await payment.save();

      await this.logTransaction(
        payment._id as Types.ObjectId,
        TransactionType.CREATE,
        { amount: totalAmount, requestIds: dto.requestIds },
        'Created cash payment request',
      );
      await this.assertStillPayable(payment, dto.expectedAmount);

      return {
        paymentId: (payment._id as Types.ObjectId).toString(),
        message: 'Vui lòng đến quầy thu ngân để thanh toán',
      };
    }
  }

  /**
   * FIN-01: gọi sau khi giao dịch đã lưu và link đã tạo. Khoản thu có thể bị huỷ (hoặc
   * giao dịch bị thay thế) trong lúc chờ PayOS; khi đó huỷ link, đóng giao dịch và trả 409
   * để không link nào của khoản đã huỷ tới tay người dùng.
   * Huỷ xảy ra SAU bước này thì bước quét của cancelClassPaymentRequest thấy giao dịch.
   */
  private async assertStillPayable(
    payment: PaymentDocument,
    expectedAmount?: number,
    orderCode?: number,
  ): Promise<void> {
    const stillOpen = await this.paymentModel.exists({
      _id: payment._id,
      status: { $nin: [PaymentStatus.CANCELLED, PaymentStatus.FAILED] },
    });
    if (
      stillOpen &&
      !(await this.paymentRequestsService.isPaymentStale(
        payment.requestIds,
        payment.amount,
      ))
    ) {
      return;
    }
    if (orderCode !== undefined) {
      await this.payosGateway.cancelPaymentLink(
        orderCode,
        'Khoan thu da huy',
      );
    }
    await this.markPaymentCancelled(
      payment,
      'Khoản thu bị huỷ, đổi số tiền hoặc giao dịch đã được thay thế khi đang tạo',
      TransactionType.SYSTEM,
    );
    // Khoản bị sửa đúng lúc đang tạo: báo đúng lý do như khi kiểm ở đầu createPayment.
    if (expectedAmount != null) {
      const { totalAmount } =
        await this.paymentRequestsService.validateRequestsForPayment(
          payment.requestIds.map(String),
          String(payment.studentId),
        );
      this.assertExpectedAmount(expectedAmount, totalAmount);
    }
    throw new ConflictException({
      statusCode: 409,
      code: 'PAYMENT_REQUEST_NOT_PAYABLE',
      message:
        'Khoản thu vừa thay đổi hoặc vừa có giao dịch khác. Vui lòng tải lại danh sách.',
    });
  }

  /** FIN-04: số tiền gia đình đang thấy phải bằng số sẽ thu. */
  private assertExpectedAmount(
    expectedAmount: number | null | undefined,
    currentAmount: number,
  ): void {
    if (expectedAmount == null || expectedAmount === currentAmount) return;
    throw new ConflictException({
      statusCode: 409,
      code: 'CHARGE_AMOUNT_CHANGED',
      message: `Số tiền phải đóng vừa thay đổi, hiện là ${formatVnd(currentAmount)}. Vui lòng xem lại trước khi thanh toán.`,
      currentAmount,
    });
  }

  // ==================== SUCCESS TRANSITION (ATOMIC) ====================

  /**
   * Chuyển giao dịch sang SUCCESS bằng một lệnh cập nhật có điều kiện.
   * Chỉ một lời gọi thắng; các lời gọi trùng (webhook gửi lại, bấm 2 lần,
   * admin xác nhận song song) nhận về null và không tạo tác dụng phụ.
   */
  private async markPaymentSucceeded(
    paymentId: Types.ObjectId,
    fromStatuses: PaymentStatus[],
    extraSet: UpdateQuery<PaymentDocument>['$set'],
    txType: TransactionType,
    rawData: Record<string, unknown>,
    message: string,
    performedBy?: Types.ObjectId,
  ): Promise<PaymentDocument | null> {
    const filter: FilterQuery<PaymentDocument> = {
      _id: paymentId,
      status: { $in: fromStatuses },
    };
    const updated = await this.paymentModel.findOneAndUpdate(
      filter,
      {
        $set: {
          status: PaymentStatus.SUCCESS,
          paidAt: new Date(),
          ...extraSet,
          // Đặt sau extraSet để không bị ghi đè: thứ tự ghi nhận thật trên server
          succeededAt: new Date(),
          receiptDue: true,
        },
      },
      { new: true },
    );

    if (!updated) return null;

    await this.settleRequestsOrFlagDuplicate(updated);
    // FIN-07: sau khi khoản phí đã được gắn. Cấp lỗi chỉ ghi log, cron cấp nốt.
    await this.receiptNumbers.ensure(updated._id);
    await this.emitPaymentStatusUpdated(updated);
    await this.logTransaction(
      updated._id as Types.ObjectId,
      txType,
      rawData,
      message,
      performedBy,
    );
    await this.notifyPaymentSucceeded(updated);
    return updated;
  }

  // ==================== NOTIFICATIONS (BE-17) ====================

  private formatVnd(amount: number): string {
    return formatVnd(amount);
  }

  /** Phụ huynh liên kết với học sinh: childrenIds chứa id hoặc childEmail = email học sinh. */
  private async findParentIdsOfStudent(
    studentId: string,
    studentEmail?: string,
  ): Promise<string[]> {
    const or: FilterQuery<UserDocument>[] = [{ childrenIds: studentId }];
    if (studentEmail) {
      const escaped = studentEmail.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      or.push({ childEmail: { $regex: `^\\s*${escaped}\\s*$`, $options: 'i' } });
    }
    const parents: Array<{ _id: unknown }> = await this.userModel
      .find({ role: UserRole.Parent, $or: or }, { _id: 1 })
      .lean();
    return parents
      .map((p) => toIdString(p._id))
      .filter((id): id is string => id !== null);
  }

  /**
   * Gửi 1 thông báo cho mỗi người nhận, dedupe theo (người nhận, dedupeKey):
   * webhook gửi lại hoặc gọi trùng không tạo thông báo thứ 2.
   * Lỗi gửi chỉ ghi log, không làm hỏng giao dịch đã ghi nhận.
   */
  private async notifyOnce(
    recipients: Iterable<string>,
    dedupeKey: string,
    content: { title: string; body: string; type: string; studentId?: string },
  ): Promise<void> {
    for (const userId of new Set(recipients)) {
      try {
        await this.notifications.createOnce({ ...content, userId }, dedupeKey);
      } catch (error) {
        this.logger.warn(
          `Không tạo được thông báo ${dedupeKey} cho ${userId}: ${(error as Error).message}`,
        );
      }
    }
  }

  /** Thanh toán thành công: báo người trả, học sinh và phụ huynh của học sinh. */
  private async notifyPaymentSucceeded(payment: PaymentDocument): Promise<void> {
    try {
      const paymentId = (payment._id as Types.ObjectId).toString();
      const studentId = toIdString(payment.studentId);
      const student = studentId
        ? await this.userModel
            .findById(studentId, { name: 1, email: 1 })
            .lean<{ name?: string; email?: string }>()
        : null;
      const recipients = [
        toIdString(payment.paidBy),
        studentId,
        ...(studentId
          ? await this.findParentIdsOfStudent(studentId, student?.email)
          : []),
      ].filter((id): id is string => id !== null);

      const what = payment.subjectName ? `học phí ${payment.subjectName}` : 'học phí';
      const who = student?.name ? ` của học sinh ${student.name}` : '';
      const how = payment.method === PaymentMethod.CASH ? ' bằng tiền mặt' : '';
      await this.notifyOnce(recipients, `payment:success:${paymentId}`, {
        title: 'Thanh toán thành công',
        body: `Trung tâm đã nhận ${this.formatVnd(payment.amount)}${how} cho ${what}${who}.`,
        type: 'success',
        ...(studentId ? { studentId } : {}),
      });
    } catch (error) {
      this.logger.warn(
        `Không gửi được thông báo thanh toán thành công: ${(error as Error).message}`,
      );
    }
  }

  /** Báo số tiền mới. Chỉ nêu khoản gia đình đang thấy, không nêu học bổng hay lý do. */
  private async notifyRepriced(
    studentId: string,
    repriced: RepricedRequest[],
    paymentsClosed: boolean,
  ): Promise<void> {
    const visible = repriced.filter((r) => r.visibleToFamily);
    if (visible.length === 0) return;
    try {
      const lines = visible.map(
        (r) =>
          `${r.title} lớp ${r.className}: ${this.formatVnd(r.from)} thành ${this.formatVnd(r.to)}`,
      );
      const body = [
        `${lines.join('; ')}.`,
        ...(paymentsClosed
          ? ['Giao dịch đang chờ đã được huỷ, vui lòng thanh toán lại theo số mới.']
          : []),
      ].join(' ');
      const dedupeKey = `payment:repriced:${studentId}:${String(new Types.ObjectId())}`;
      await this.notifications.createManyOnce(
        (await findStudentParentRecipients(this.userModel, [studentId])).map(
          ({ userId }) => ({
            dto: {
              userId,
              studentId,
              type: 'info',
              title: 'Học phí vừa được tính lại',
              body,
              link: tuitionLink(studentId),
            },
            dedupeKey,
          }),
        ),
      );
    } catch (error) {
      this.logger.warn(
        `Không gửi được thông báo tính lại học phí: ${(error as Error).message}`,
      );
    }
  }

  /** Admin huỷ yêu cầu tiền mặt: báo người tạo yêu cầu và học sinh. */
  private async notifyCashCancelled(
    payment: PaymentDocument,
    reason: string,
  ): Promise<void> {
    try {
      const paymentId = (payment._id as Types.ObjectId).toString();
      const studentId = toIdString(payment.studentId);
      const recipients = [toIdString(payment.paidBy), studentId].filter(
        (id): id is string => id !== null,
      );
      await this.notifyOnce(recipients, `payment:cash-cancelled:${paymentId}`, {
        title: 'Yêu cầu nộp tiền mặt đã bị huỷ',
        body: `Yêu cầu nộp tiền mặt ${this.formatVnd(payment.amount)} đã được trung tâm huỷ. Lý do: ${reason.trim()}. Bạn có thể thanh toán lại.`,
        type: 'warning',
        ...(studentId ? { studentId } : {}),
      });
    } catch (error) {
      this.logger.warn(
        `Không gửi được thông báo huỷ yêu cầu tiền mặt: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Sau khi một giao dịch thành công: nếu khoản phí đã có giao dịch thành
   * công khác (trả trùng do race hoặc trả bằng link cũ), giao dịch được ghi
   * nhận SUCCESS sớm nhất (succeededAt, rồi _id) là "chính" và được gắn vào
   * khoản phí; các giao dịch còn lại bị gắn cờ cần đối soát để admin hoàn
   * tiền, KHÔNG ghi đè khoản phí. Giao dịch cũ chưa có succeededAt (null)
   * được xếp trước, nên giữ nguyên liên kết hiện có.
   * Giao dịch đã hoàn hết, hoặc đã/đang đối soát mà không trả cho khoản nào, không được
   * làm "chính": nếu không thì PH trả lại sau khi hoàn tiền sẽ bị coi là trả trùng.
   */
  private async settleRequestsOrFlagDuplicate(
    updated: PaymentDocument,
  ): Promise<void> {
    const found: SiblingPayment[] = await this.paymentModel
      .find(
        {
          requestIds: { $in: updated.requestIds },
          status: PaymentStatus.SUCCESS,
        },
        {
          _id: 1,
          amount: 1,
          refundedAmount: 1,
          needsReconciliation: 1,
          reconciliationResolvedAt: 1,
        },
      )
      .sort({ succeededAt: 1, _id: 1 })
      .lean();
    const siblings: SiblingPayment[] = [];
    for (const s of found) {
      if (await this.canHoldRequests(s)) siblings.push(s);
    }

    const selfId = (updated._id as Types.ObjectId).toString();
    const primaryId = siblings.length > 0 ? siblings[0]._id.toString() : selfId;
    const duplicates = siblings.filter((s) => s._id.toString() !== primaryId);

    if (duplicates.length > 0) {
      const note = `Trả trùng khoản phí với giao dịch ${primaryId}. Cần hoàn tiền hoặc đối soát.`;
      const flagged = await this.paymentModel.updateMany(
        {
          _id: { $in: duplicates.map((d) => d._id) },
          needsReconciliation: { $ne: true },
          reconciliationResolvedAt: null, // đã đối soát xong thì không gắn cờ lại
        },
        { $set: { needsReconciliation: true, reconciliationNote: note } },
      );
      if (flagged.modifiedCount > 0) {
        this.logger.error(`Phát hiện trả trùng: ${note}`);
        for (const dup of duplicates) {
          await this.logTransaction(
            dup._id,
            TransactionType.SYSTEM,
            { primaryPaymentId: primaryId },
            'Phát hiện trả trùng, cần đối soát',
          );
        }
      }
    }

    if (primaryId === selfId) {
      if (await this.applyToRequests(updated)) {
        updated.needsReconciliation = true;
      }
    } else {
      updated.needsReconciliation = true;
    }
  }

  /** Giao dịch thành công này còn có thể là giao dịch "chính" trả cho khoản phí không. */
  private async canHoldRequests(p: SiblingPayment): Promise<boolean> {
    if (p.refundedAmount && p.refundedAmount >= p.amount) return false;
    if (!p.needsReconciliation && !p.reconciliationResolvedAt) return true;
    const paid = await this.paymentRequestsService.findRequestsPaidBy(p._id);
    return paid.length > 0;
  }

  /**
   * FIN-01: gắn giao dịch thành công vào khoản phí. Nếu có khoản đã huỷ hoặc đã trả bằng
   * giao dịch khác (markAsPaid không đổi được) thì gắn cờ đối soát để admin hoàn tiền.
   * Trả true nếu giao dịch bị gắn cờ.
   */
  private async applyToRequests(payment: PaymentDocument): Promise<boolean> {
    const paymentId = payment._id as Types.ObjectId;
    const result = await this.paymentRequestsService.markAsPaid(
      payment.requestIds.map((id) => id.toString()),
      paymentId,
      { receivedAmount: payment.amount },
    );
    if (!result || (result.unsettled <= 0 && !result.overpaid)) return false;
    const note =
      result.unsettled > 0
        ? 'Tiền về cho khoản đã huỷ/đã trả hoặc vừa đổi số tiền, cần hoàn tiền hoặc đối soát.'
        : `Học phí đã giảm sau khi tạo giao dịch, thừa ${this.formatVnd(result.overpaid ?? 0)}. Cần hoàn tiền hoặc đối soát.`;
    const flagged = await this.paymentModel.updateOne(
      { _id: paymentId, needsReconciliation: { $ne: true } },
      { $set: { needsReconciliation: true, reconciliationNote: note } },
    );
    if (flagged.modifiedCount > 0) {
      this.logger.error(`Giao dịch ${paymentId.toString()}: ${note}`);
      await this.logTransaction(
        paymentId,
        TransactionType.SYSTEM,
        { ...result },
        note,
      );
    }
    return true;
  }

  /**
   * FIN-01: admin huỷ khoản thu của lớp. Huỷ khoản HS còn nợ, rồi đóng mọi giao dịch còn
   * mở trên các khoản đó (PayOS: huỷ link, lỗi PayOS chỉ ghi log; tiền mặt chờ xác nhận
   * cũng huỷ). Tiền vẫn về sau đó thì webhook ghi nhận + gắn cờ đối soát.
   * Chạy lại được: lần trước chết giữa chừng thì lần này dọn nốt; chỉ trả 409 khi
   * khoản đã huỷ và không còn gì phải dọn.
   */
  async cancelClassPaymentRequest(
    classRequestId: string,
    adminId: string | Types.ObjectId,
    reason: string,
  ): Promise<{
    success: boolean;
    cancelledRequests: number;
    cancelledPayments: number;
  }> {
    const { cancelledRequestIds, newlyCancelled, wasCancelled } =
      await this.paymentRequestsService.cancelClassPaymentRequest(
        classRequestId,
        adminId,
        reason,
      );
    const openPayments = await this.findOpenPayments(cancelledRequestIds);

    if (wasCancelled && newlyCancelled === 0 && openPayments.length === 0) {
      throw alreadyCancelled();
    }
    return {
      success: true,
      cancelledRequests: newlyCancelled,
      cancelledPayments: await this.closeOpenPayments(openPayments, {
        classRequestId,
        adminId,
        reason,
      }),
    };
  }

  /**
   * FIN-13: học bổng vừa đổi và admin chọn tính lại khoản chưa đóng. Ghi số mới trước, đóng giao
   * dịch đang mở sau: giao dịch tạo xen giữa sẽ tự thấy số tiền không khớp (assertStillPayable).
   */
  async repriceUnpaid(
    studentId: string,
    affects: (period: string) => boolean,
    adminId: string,
  ): Promise<{
    updated: number;
    cancelledPayments: number;
    discountTotal: number;
    capExceededClasses: string[];
    keptAdjusted: number;
  }> {
    const { repriced, checkedIds, capExceededClasses, keptAdjusted } =
      await this.paymentRequestsService.repriceUnpaid(studentId, affects);
    // So theo số tiền, không theo danh sách vừa đổi: lần trước có thể dừng ngay trước bước này.
    const stale: PaymentDocument[] = [];
    for (const open of await this.findOpenPayments(checkedIds)) {
      const { requestIds, amount } = open;
      if (
        await this.paymentRequestsService.isPaymentStale(requestIds, amount)
      ) {
        stale.push(open);
      }
    }
    const cancelledPayments = await this.closeOpenPayments(
      stale,
      { studentId, adminId, reason: 'Học phí vừa được tính lại' },
    );
    await this.notifyRepriced(studentId, repriced, cancelledPayments > 0);
    return {
      updated: repriced.length,
      cancelledPayments,
      discountTotal: repriced.reduce((sum, r) => sum + r.discountAmount, 0),
      capExceededClasses,
      keptAdjusted,
    };
  }

  /**
   * FIN-04: admin sửa khoản của một học sinh. Ghi khoản trước, đóng giao dịch đang mở sau, như
   * repriceUnpaid. Gia hạn không đổi số tiền nên link đang mở vẫn dùng được.
   */
  async changeCharge(
    id: string,
    dto: ChangeChargeDto,
    adminId: string,
  ): Promise<{ charge: AdminPaymentRequest; cancelledPayments: number }> {
    const change = await this.paymentRequestsService.changeCharge(
      id,
      dto,
      adminId,
    );
    const { _id } = change.charge;
    const chargeId = String(_id);
    const cancelledPayments =
      dto.action === 'adjust' || dto.action === 'waive'
        ? await this.closeOpenPayments(await this.findOpenPayments([chargeId]), {
            chargeId,
            adminId,
            // Gia đình đọc được câu này trong giao dịch, nên không đưa lý do của admin vào.
            reason:
              dto.action === 'waive'
                ? 'Khoản học phí vừa được miễn'
                : 'Học phí vừa được điều chỉnh',
          })
        : 0;
    await this.tuitionNotices.chargeChanged(change, cancelledPayments > 0);
    return {
      charge: await this.paymentRequestsService.getChargeForAdmin(_id),
      cancelledPayments,
    };
  }

  /**
   * Từ chối ngoại lệ học bổng: huỷ khoản thu của lớp như cancelClassPaymentRequest. Trả về khoản
   * thu của lớp.
   */
  async rejectException(
    classRequestId: string,
    adminId: string,
    reason?: string,
  ): Promise<ClassPaymentRequest> {
    const { request, cancelledRequestIds } =
      await this.paymentRequestsService.rejectException(
        classRequestId,
        adminId,
        reason,
      );
    await this.closeOpenPayments(
      await this.findOpenPayments(cancelledRequestIds),
      { classRequestId, adminId, reason: reason ?? DEFAULT_REJECT_REASON },
    );
    return request;
  }

  /** Giao dịch chưa xong của các khoản HS này. */
  private async findOpenPayments(
    requestIds: string[],
  ): Promise<PaymentDocument[]> {
    if (requestIds.length === 0) return [];
    return this.paymentModel.find({
      requestIds: { $in: requestIds.map((id) => new Types.ObjectId(id)) },
      status: { $in: OPEN_STATUSES },
    });
  }

  /**
   * Đóng giao dịch của khoản thu bị huỷ hoặc vừa đổi số tiền, kèm link PayOS. Trả số giao dịch vừa
   * đóng. Có `classRequestId` là khoản thu của lớp bị huỷ, có `studentId` là tính lại học phí,
   * có `chargeId` là admin sửa khoản của một em, có `classId` là em rời lớp đó.
   */
  private async closeOpenPayments(
    openPayments: PaymentDocument[],
    {
      adminId,
      reason,
      ...source
    }: {
      adminId?: string | Types.ObjectId;
      reason: string;
    } & (
      | { classRequestId: string }
      | { studentId: string }
      | { chargeId: string }
      | { classId: string }
    ),
  ): Promise<number> {
    const cancelled = 'classRequestId' in source;
    const adminObjectId = adminId
      ? new Types.ObjectId(String(adminId))
      : undefined;
    let cancelledPayments = 0;
    for (const open of openPayments) {
      const orderCode =
        open.method === PaymentMethod.PAYOS
          ? parsePayosOrderCode(open.vnpTxnRef)
          : null;
      if (orderCode !== null) {
        await this.payosGateway.cancelPaymentLink(
          orderCode,
          cancelled ? 'Trung tam huy khoan thu' : 'Hoc phi vua tinh lai',
        );
      }
      const result = await this.paymentModel.updateOne(
        { _id: open._id, status: { $in: OPEN_STATUSES } },
        {
          $set: {
            status: PaymentStatus.CANCELLED,
            failReason: cancelled ? `Khoản thu bị huỷ: ${reason}` : reason,
          },
        },
      );
      if (result.modifiedCount > 0) {
        cancelledPayments++;
        await this.logTransaction(
          open._id as Types.ObjectId,
          TransactionType.SYSTEM,
          { previousStatus: open.status, ...source, reason },
          cancelled
            ? 'Cancelled: khoản thu của lớp bị huỷ'
            : 'chargeId' in source
              ? 'Cancelled: admin sửa khoản của học sinh'
              : 'classId' in source
                ? 'Cancelled: học sinh rời lớp'
              : 'Cancelled: học phí được tính lại theo học bổng',
          adminObjectId,
        );
        await this.emitPaymentStatusUpdated(
          (await this.paymentModel.findById(open._id)) ?? open,
        );
      }
    }
    return cancelledPayments;
  }

  // ==================== RECONCILIATION (ADMIN) ====================

  async findPaymentsNeedingReconciliation(): Promise<Payment[]> {
    return this.paymentModel
      .find({ needsReconciliation: true })
      .populate('studentId', 'name email studentCode')
      .populate('paidBy', 'name email')
      .sort({ updatedAt: -1 });
  }

  /**
   * Ghi kết quả đối soát. Ba bước để lỗi giữa chừng vẫn chạy lại được:
   * 1. ghi outcome + refundedAmount (chỉ khi chưa có), vẫn giữ cờ;
   * 2. sửa công nợ theo kết quả;
   * 3. gỡ cờ.
   * Gọi lại khi đã qua bước 1 thì chạy tiếp; kết quả khác với lần trước thì 409.
   */
  async resolveReconciliation(
    paymentId: string,
    adminId: string,
    dto: ResolveReconciliationDto,
  ): Promise<{ success: boolean; message: string }> {
    const { note, outcome } = dto;
    if (!Types.ObjectId.isValid(paymentId)) {
      throw new NotFoundException('Không có giao dịch cần đối soát với mã này');
    }
    if (outcome === 'kept' && dto.refundedAmount !== undefined) {
      throw new BadRequestException('Giữ tiền thì không nhập số tiền hoàn');
    }
    const flagged = await this.paymentModel.findOne({
      _id: new Types.ObjectId(paymentId),
      needsReconciliation: true,
    });
    if (!flagged) {
      throw new NotFoundException('Không có giao dịch cần đối soát với mã này');
    }
    const refundedAmount =
      outcome === 'refunded' ? (dto.refundedAmount ?? flagged.amount) : 0;
    if (!flagged.reconciliationOutcome) {
      await this.assertOutcomeAllowed(flagged, refundedAmount);
      await this.paymentModel.updateOne(
        {
          _id: flagged._id,
          needsReconciliation: true,
          reconciliationOutcome: null,
        },
        {
          $set: {
            reconciliationOutcome: outcome,
            refundedAmount,
            ...(refundedAmount > 0 ? { refundedAt: new Date() } : {}),
          },
        },
      );
    }
    // Đọc lại: admin khác có thể vừa ghi kết quả khác, hoặc lần trước dừng giữa chừng.
    const claimed = await this.paymentModel.findOne({
      _id: flagged._id,
      needsReconciliation: true,
    });
    if (!claimed) {
      throw new NotFoundException('Không có giao dịch cần đối soát với mã này');
    }
    if (
      claimed.reconciliationOutcome !== outcome ||
      (claimed.refundedAmount ?? 0) !== refundedAmount
    ) {
      const saved =
        claimed.reconciliationOutcome === 'refunded'
          ? `Đã hoàn ${this.formatVnd(claimed.refundedAmount ?? 0)}`
          : 'Giữ tiền';
      throw new ConflictException({
        statusCode: 409,
        code: 'RECONCILIATION_OUTCOME_CONFLICT',
        message: `Giao dịch này đang được xử lý với kết quả "${saved}". Chọn đúng kết quả đó để hoàn tất.`,
      });
    }

    const debtNote =
      refundedAmount >= claimed.amount
        ? await this.releaseRefundedRequests(claimed)
        : await this.settleWithHeldMoney(claimed);

    const adminObjectId = new Types.ObjectId(adminId);
    const updated = await this.paymentModel.findOneAndUpdate(
      { _id: new Types.ObjectId(paymentId), needsReconciliation: true },
      {
        $set: {
          needsReconciliation: false,
          reconciliationResolvedBy: adminObjectId,
          reconciliationResolvedAt: new Date(),
        },
      },
      { new: true },
    );
    if (!updated) {
      throw new NotFoundException('Không có giao dịch cần đối soát với mã này');
    }
    await this.logTransaction(
      updated._id as Types.ObjectId,
      TransactionType.SYSTEM,
      { note, outcome, refundedAmount, debtNote },
      'Admin đã xử lý đối soát',
      adminObjectId,
    );
    return {
      success: true,
      message: ['Đã đánh dấu xử lý đối soát', debtNote]
        .filter(Boolean)
        .join('. '),
    };
  }

  /** Tiền trung tâm còn giữ ở giao dịch mà chưa dùng để trả khoản nào. */
  private async heldAmount(payment: {
    _id: unknown;
    amount: number;
    refundedAmount?: number;
  }): Promise<number> {
    const paid = await this.paymentRequestsService.findRequestsPaidBy(
      payment._id as Types.ObjectId,
    );
    return (
      payment.amount - (payment.refundedAmount ?? 0) - sumFinalAmount(paid)
    );
  }

  /**
   * Kiểm trước khi lưu kết quả. Hoàn một phần: chỉ hoàn được phần tiền không trả cho khoản
   * nào. Giữ tiền hoặc hoàn một phần: tiền còn lại phải đủ trả mọi khoản còn nợ của giao
   * dịch, nếu không thì trung tâm giữ tiền mà khoản vẫn nợ.
   */
  private async assertOutcomeAllowed(
    payment: PaymentDocument,
    refundedAmount: number,
  ): Promise<void> {
    if (refundedAmount > payment.amount) {
      throw new BadRequestException(
        'Số tiền hoàn không được lớn hơn số tiền giao dịch',
      );
    }
    if (refundedAmount === payment.amount) return;
    const max = Math.max(await this.heldAmount(payment), 0);
    if (refundedAmount <= max) {
      const due = await this.paymentRequestsService.findDueRequests(
        payment.requestIds,
      );
      const missing = sumFinalAmount(due) - (max - refundedAmount);
      if (due.length === 0 || missing <= 0) return;
      throw new BadRequestException(
        `Tiền giữ lại còn thiếu ${this.formatVnd(missing)} để trả ${due.length} khoản đang nợ của giao dịch này. Hãy hoàn ít hơn hoặc hoàn toàn bộ ${this.formatVnd(payment.amount)}`,
      );
    }
    throw new BadRequestException(
      max === 0
        ? `Toàn bộ tiền của giao dịch này đã trả cho khoản phí nên chỉ hoàn được toàn bộ ${this.formatVnd(payment.amount)}`
        : `Chỉ hoàn được tối đa ${this.formatVnd(max)} (phần không gắn với khoản phí nào), hoặc hoàn toàn bộ ${this.formatVnd(payment.amount)}`,
    );
  }

  /**
   * Đã hoàn hết: từng khoản đang trả bằng giao dịch này được chuyển sang giao dịch khác
   * còn giữ đủ tiền, không có thì mở lại thành còn nợ để PH đóng lại.
   */
  private async releaseRefundedRequests(
    payment: PaymentDocument,
  ): Promise<string> {
    const paymentId = payment._id as Types.ObjectId;
    const attached =
      await this.paymentRequestsService.findRequestsPaidBy(paymentId);
    let reopened = 0;
    for (const req of attached) {
      const others = await this.paymentModel
        .find({
          _id: { $ne: paymentId },
          requestIds: req._id,
          status: PaymentStatus.SUCCESS,
          needsReconciliation: { $ne: true },
        })
        .sort({ succeededAt: 1, _id: 1 });
      let target: PaymentDocument | undefined;
      for (const other of others) {
        if ((await this.heldAmount(other)) >= req.finalAmount) {
          target = other;
          break;
        }
      }
      await this.paymentRequestsService.releaseRequest(
        req._id,
        paymentId,
        target && {
          paymentId: target._id as Types.ObjectId,
          paidAt: target.paidAt ?? new Date(),
        },
      );
      if (!target) reopened++;
    }
    await this.paymentRequestsService.finishRelease(payment.requestIds);
    return reopened > 0
      ? `${reopened} khoản phí không còn được tính là đã đóng`
      : '';
  }

  /** Giữ tiền hoặc hoàn một phần: tiền còn giữ đủ trả các khoản còn nợ thì gắn vào. */
  private async settleWithHeldMoney(payment: PaymentDocument): Promise<string> {
    const due = await this.paymentRequestsService.findDueRequests(
      payment.requestIds,
    );
    if (due.length === 0) return '';
    const need = sumFinalAmount(due);
    const held = await this.heldAmount(payment);
    if (held < need) {
      // Đã kiểm trước khi lưu: chỉ xảy ra khi có giao dịch khác chen vào giữa chừng.
      const names = due.map((r) => r.title).join(', ');
      this.logger.warn(
        `Đối soát ${String(payment._id)}: tiền còn giữ ${held} không đủ trả ${need}, khoản còn nợ: ${due.map((r) => String(r._id)).join(', ')}`,
      );
      return `Tiền còn giữ không đủ nên các khoản sau vẫn còn nợ: ${names}`;
    }
    const { settled, unsettled } = await this.paymentRequestsService.markAsPaid(
      due.map((r) => r._id.toString()),
      payment._id as Types.ObjectId,
      { paidAt: payment.paidAt, receivedAmount: held },
    );
    const done = `${settled} khoản còn nợ đã được ghi nhận là đã đóng`;
    return unsettled > 0
      ? `${done}; ${unsettled} khoản vừa thay đổi nên chưa ghi nhận, hãy kiểm tra lại`
      : done;
  }

  /** Đóng giao dịch đang chờ (chỉ khi nó vẫn còn ở trạng thái mở). */
  private async markPaymentCancelled(
    payment: PaymentDocument,
    reason: string,
    txType: TransactionType,
  ): Promise<boolean> {
    const result = await this.paymentModel.updateOne(
      { _id: payment._id, status: { $in: OPEN_STATUSES } },
      { $set: { status: PaymentStatus.CANCELLED, failReason: reason } },
    );
    if (result.modifiedCount > 0) {
      await this.logTransaction(
        payment._id as Types.ObjectId,
        txType,
        { previousStatus: payment.status },
        `Cancelled: ${reason}`,
      );
      return true;
    }
    return false;
  }

  // ==================== ORDER CODE RESERVATION ====================

  /**
   * Lưu giao dịch với mã đơn PayOS mới. Nếu trùng mã (E11000 trên vnpTxnRef,
   * xác suất rất thấp khi 2 người tạo cùng mili-giây) thì sinh mã khác và thử
   * lại, tối đa ORDER_CODE_MAX_ATTEMPTS lần.
   */
  private async reservePayosOrderCode(
    payment: PaymentDocument,
  ): Promise<number> {
    for (let attempt = 1; attempt <= ORDER_CODE_MAX_ATTEMPTS; attempt++) {
      const orderCode = PayosGateway.generateOrderCode();
      payment.vnpTxnRef = `PAYOS_${orderCode}`;
      try {
        await payment.save();
        return orderCode;
      } catch (error) {
        if (!isDuplicateKeyError(error, 'vnpTxnRef')) throw error;
        this.logger.warn(
          `Trùng mã đơn PayOS ${orderCode} (lần ${attempt}/${ORDER_CODE_MAX_ATTEMPTS}), sinh mã mới`,
        );
      }
    }
    throw new ServiceUnavailableException(
      'Hệ thống đang bận, vui lòng thử lại sau ít phút',
    );
  }

  // ==================== SUPERSEDE OPEN PAYMENTS ====================

  /**
   * Trước khi tạo giao dịch mới, đóng mọi giao dịch còn mở trên cùng khoản
   * phí, để không bao giờ có 2 giao dịch chờ song song cho một khoản.
   * Với PayOS: hỏi trạng thái thật trước. Nếu người dùng đã trả tiền link cũ
   * thì ghi nhận thanh toán và từ chối tạo giao dịch mới.
   */
  private async supersedeOpenPayments(requestIds: string[]): Promise<void> {
    const openPayments = await this.paymentModel.find({
      requestIds: { $in: requestIds.map((id) => new Types.ObjectId(id)) },
      status: { $in: OPEN_STATUSES },
    });

    // Tiền mặt đang chờ xác nhận: KHÔNG tự huỷ (phụ huynh có thể đã đưa tiền
    // cho nhân viên). Chặn tạo giao dịch mới; chỉ admin được huỷ yêu cầu này.
    if (openPayments.some((p) => p.status === PaymentStatus.PENDING_CASH)) {
      throw new ConflictException(
        'Khoản phí đang chờ xác nhận nộp tiền mặt. Vui lòng liên hệ trung tâm để xác nhận hoặc huỷ yêu cầu tiền mặt trước khi thanh toán cách khác.',
      );
    }

    for (const open of openPayments) {
      const orderCode =
        open.method === PaymentMethod.PAYOS
          ? parsePayosOrderCode(open.vnpTxnRef)
          : null;

      if (orderCode !== null && this.payosGateway.isConfigured) {
        if (
          await this.recordIfPaid(
            open,
            orderCode,
            'PayOS: phát hiện đã thanh toán khi tạo giao dịch mới',
          )
        ) {
          throw new BadRequestException(
            'Khoản phí này đã được thanh toán. Vui lòng tải lại trang.',
          );
        }

        await this.payosGateway.cancelPaymentLink(
          orderCode,
          'Thay the boi giao dich moi',
        );
      }

      await this.markPaymentCancelled(
        open,
        'Thay thế bởi giao dịch mới',
        TransactionType.SYSTEM,
      );
    }
  }

  /** Hỏi PayOS: link đã được trả thì ghi nhận ngay, không chờ webhook. Không hỏi được thì false. */
  private async recordIfPaid(
    open: PaymentDocument,
    orderCode: number,
    message: string,
  ): Promise<boolean> {
    const link = await this.payosGateway
      .getPaymentLink(orderCode)
      .catch((error: Error) => {
        this.logger.warn(
          `Không lấy được trạng thái PayOS ${orderCode}: ${error.message}`,
        );
        return null;
      });
    if (link?.status !== 'PAID' || link.amountPaid < open.amount) return false;
    await this.markPaymentSucceeded(
      open._id as Types.ObjectId,
      OPEN_STATUSES,
      { vnpTransactionNo: `PAYOS_${orderCode}` },
      TransactionType.SYSTEM,
      { orderCode, payosStatus: link.status },
      message,
    );
    return true;
  }

  // ==================== HỌC SINH RỜI LỚP (FIN-05) ====================

  /** Các khoản đang có yêu cầu nộp tiền mặt chờ admin xác nhận. */
  async awaitingCash(chargeIds: string[]): Promise<Set<string>> {
    const open = await this.findOpenPayments(chargeIds);
    return new Set(
      open
        .filter((p) => p.status === PaymentStatus.PENDING_CASH)
        .flatMap((p) => p.requestIds.map(String)),
    );
  }

  /** Ghi nhận link PayOS đã trả mà webhook chưa tới. Trả true nếu có giao dịch vừa được ghi nhận. */
  async recordPaidLinks(chargeIds: string[]): Promise<boolean> {
    if (!this.payosGateway.isConfigured) return false;
    let recorded = false;
    for (const open of await this.findOpenPayments(chargeIds)) {
      const orderCode =
        open.method === PaymentMethod.PAYOS
          ? parsePayosOrderCode(open.vnpTxnRef)
          : null;
      if (
        orderCode !== null &&
        (await this.recordIfPaid(
          open,
          orderCode,
          'PayOS: phát hiện đã thanh toán khi học sinh rời lớp',
        ))
      ) {
        recorded = true;
      }
    }
    return recorded;
  }

  /** Đóng giao dịch đang mở có khoản đã huỷ hoặc không còn đúng số tiền, kèm link PayOS. */
  async closeStalePayments(
    chargeIds: string[],
    source: { classId: string; adminId?: string },
  ): Promise<number> {
    const stale: PaymentDocument[] = [];
    for (const open of await this.findOpenPayments(chargeIds)) {
      const { requestIds, amount } = open;
      if (
        await this.paymentRequestsService.isPaymentStale(requestIds, amount)
      ) {
        stale.push(open);
      }
    }
    return this.closeOpenPayments(stale, {
      ...source,
      reason: 'Học sinh rời lớp nên học phí thay đổi',
    });
  }

  // ==================== PAYOS HANDLERS ====================

  /**
   * Webhook PayOS: nguồn sự thật duy nhất để ghi nhận thanh toán online.
   * - Kiểm chữ ký bằng checksum key (sai chữ ký → 400).
   * - Chỉ xử lý khi code = '00' và số tiền khớp.
   * - Cập nhật có điều kiện, gửi lại nhiều lần không tạo tác dụng phụ.
   */
  async handlePayosWebhook(
    body: PayosWebhook,
  ): Promise<{ success: boolean; message: string }> {
    let data: PayosWebhook['data'];
    try {
      data = await this.payosGateway.verifyWebhook(body);
    } catch (error) {
      this.logger.warn(`PayOS webhook bị từ chối: ${(error as Error).message}`);
      throw new BadRequestException('Invalid webhook signature');
    }

    const orderCode = data.orderCode;
    const payment = await this.paymentModel.findOne({
      vnpTxnRef: `PAYOS_${orderCode}`,
    });

    if (!payment) {
      // PayOS gửi dữ liệu mẫu khi đăng ký webhook: trả 200 để xác nhận URL
      this.logger.log(`PayOS webhook: không có giao dịch ${orderCode}`);
      return { success: true, message: 'Payment not found' };
    }

    if (body.code !== '00' || data.code !== '00') {
      await this.logTransaction(
        payment._id as Types.ObjectId,
        TransactionType.IPN,
        { orderCode, code: body.code, dataCode: data.code },
        'PayOS Webhook: giao dịch không thành công, bỏ qua',
      );
      return { success: true, message: 'Ignored non-success webhook' };
    }

    if (data.amount !== payment.amount) {
      await this.logTransaction(
        payment._id as Types.ObjectId,
        TransactionType.IPN,
        { orderCode, received: data.amount, expected: payment.amount },
        'PayOS Webhook: SỐ TIỀN KHÔNG KHỚP, không ghi nhận thanh toán',
      );
      this.logger.error(
        `PayOS webhook amount mismatch cho ${orderCode}: nhận ${data.amount}, cần ${payment.amount}`,
      );
      return { success: false, message: 'Amount mismatch' };
    }

    if (payment.status === PaymentStatus.SUCCESS) {
      // Tự đồng bộ lại khoản phí nếu lần trước bị lỗi giữa chừng (idempotent).
      // Giao dịch đang bị gắn cờ trả trùng thì không được gắn vào khoản phí; giao dịch
      // admin đã đối soát xong thì giữ nguyên kết quả, không gắn cờ lại.
      if (!payment.needsReconciliation && !payment.reconciliationResolvedAt) {
        await this.applyToRequests(payment);
      }
      await this.receiptNumbers.ensure(payment._id);
      return { success: true, message: 'Already processed' };
    }

    // Tiền đã thực sự về (chữ ký hợp lệ): KHÔNG bỏ qua, kể cả khi giao dịch
    // đã bị đóng phía hệ thống (vd. trả bằng link/QR cũ sau khi tạo mới).
    // Trường hợp đó gắn cờ cho admin đối soát.
    const wasClosed = !OPEN_STATUSES.includes(payment.status);
    const updated = await this.markPaymentSucceeded(
      payment._id as Types.ObjectId,
      [...OPEN_STATUSES, PaymentStatus.CANCELLED, PaymentStatus.FAILED],
      {
        paidAt: payosTime(data.transactionDateTime),
        vnpTransactionNo: data.reference || `PAYOS_${orderCode}`,
        ...(wasClosed
          ? {
              needsReconciliation: true,
              reconciliationNote: `Nhận tiền cho giao dịch đã ở trạng thái "${payment.status}". Kiểm tra trả trùng / hoàn tiền.`,
            }
          : {}),
      },
      TransactionType.IPN,
      {
        orderCode,
        amount: data.amount,
        reference: data.reference,
        transactionDateTime: data.transactionDateTime,
        previousStatus: payment.status,
      },
      wasClosed
        ? `PayOS Webhook: SUCCESS (giao dịch đang ở trạng thái ${payment.status}, cần đối soát)`
        : 'PayOS Webhook: SUCCESS',
    );

    return updated
      ? { success: true, message: 'Payment confirmed' }
      : { success: true, message: 'Already processed' };
  }

  /**
   * Người dùng quay về từ trang PayOS. KHÔNG tin tham số trên URL:
   * server tự hỏi PayOS trạng thái thật của link.
   */
  async handlePayosReturn(queryParams: PayosReturnQuery): Promise<{
    success: boolean;
    paymentId: string;
    message: string;
    platform: 'web' | 'mobile';
  }> {
    const orderCode = parsePayosOrderCode(`PAYOS_${queryParams.orderCode}`);
    if (orderCode === null) {
      return {
        success: false,
        paymentId: '',
        message: 'Thiếu mã giao dịch',
        platform: 'web',
      };
    }

    const payment = await this.paymentModel.findOne({
      vnpTxnRef: `PAYOS_${orderCode}`,
    });

    if (!payment) {
      return {
        success: false,
        paymentId: '',
        message: 'Không tìm thấy giao dịch',
        platform: 'web',
      };
    }

    const paymentId = (payment._id as Types.ObjectId).toString();
    const platform: 'web' | 'mobile' =
      payment.returnPlatform === 'mobile' ? 'mobile' : 'web';
    const result = (success: boolean, message: string) => ({
      success,
      paymentId,
      message,
      platform,
    });

    if (payment.status === PaymentStatus.SUCCESS) {
      return result(true, 'Thanh toán thành công');
    }
    if (!OPEN_STATUSES.includes(payment.status)) {
      return result(false, 'Giao dịch đã bị hủy');
    }

    // Giao dịch quá cũ: không gọi PayOS nữa (route công khai, tránh bị dùng để khuếch đại
    // lời gọi). Kết quả cuối vẫn do webhook có chữ ký ghi nhận.
    const createdAt = (payment as { createdAt?: Date }).createdAt;
    if (
      createdAt instanceof Date &&
      Date.now() - createdAt.getTime() > RETURN_LOOKUP_MAX_AGE_MS
    ) {
      return result(false, 'Đang xử lý giao dịch');
    }

    const link = await this.payosGateway
      .getPaymentLink(orderCode)
      .catch((error: Error) => {
        this.logger.warn(
          `PayOS return: không lấy được trạng thái ${orderCode}: ${error.message}`,
        );
        return null;
      });

    if (!link) {
      return result(false, 'Đang xử lý giao dịch');
    }

    if (link.status === 'PAID' && link.amountPaid >= payment.amount) {
      const updated = await this.markPaymentSucceeded(
        payment._id as Types.ObjectId,
        OPEN_STATUSES,
        { vnpTransactionNo: `PAYOS_${orderCode}` },
        TransactionType.RETURN_URL,
        { orderCode, payosStatus: link.status, amountPaid: link.amountPaid },
        'PayOS Return: SUCCESS (đã xác minh với PayOS)',
      );
      // updated = null nghĩa là webhook đã ghi nhận trước đó
      void updated;
      return result(true, 'Thanh toán thành công');
    }

    if (['CANCELLED', 'EXPIRED', 'FAILED'].includes(link.status)) {
      await this.markPaymentCancelled(
        payment,
        `PayOS: ${link.status}`,
        TransactionType.RETURN_URL,
      );
      return result(false, 'Giao dịch đã bị hủy');
    }

    return result(false, 'Đang xử lý giao dịch');
  }

  // ==================== FAKE PAYOS HANDLERS (CHỈ DÙNG KHI DEV) ====================

  async handleFakePayosCallback(
    paymentId: string,
    status: 'SUCCESS' | 'CANCELLED',
    actor: PaymentActor,
  ): Promise<{ success: boolean; message: string }> {
    if (!PaymentGatewayFactory.isFakeEnabled()) {
      throw new NotFoundException();
    }

    const payment = await this.paymentModel.findById(paymentId);

    if (!payment || !sameId(payment.paidBy, actor._id)) {
      throw new NotFoundException('Không tìm thấy giao dịch');
    }

    if (payment.method !== PaymentMethod.FAKE) {
      throw new BadRequestException('Không phải giao dịch Fake PayOS');
    }

    if (payment.status === PaymentStatus.SUCCESS) {
      return { success: true, message: 'Giao dịch đã thành công trước đó' };
    }

    if (status === 'SUCCESS') {
      const updated = await this.markPaymentSucceeded(
        payment._id as Types.ObjectId,
        OPEN_STATUSES,
        { vnpTransactionNo: `FAKE_TXN_${Date.now()}` },
        TransactionType.IPN,
        { status, paymentId },
        'Fake PayOS Callback: SUCCESS',
      );
      return updated
        ? { success: true, message: 'Thanh toán thành công (Fake)' }
        : { success: false, message: 'Giao dịch không còn ở trạng thái chờ' };
    }

    await this.markPaymentCancelled(
      payment,
      'User cancelled (fake)',
      TransactionType.IPN,
    );
    return { success: false, message: 'Đã huỷ giao dịch' };
  }

  // ==================== CASH HANDLERS ====================

  async confirmCashPayment(
    dto: ConfirmCashPaymentDto,
    adminId: string,
  ): Promise<{ success: boolean; message: string }> {
    const payment = await this.paymentModel.findById(dto.paymentId);

    if (!payment) {
      throw new NotFoundException('Không tìm thấy giao dịch');
    }

    if (payment.method !== PaymentMethod.CASH) {
      throw new BadRequestException('Giao dịch này không phải tiền mặt');
    }

    if (payment.status === PaymentStatus.SUCCESS) {
      return { success: true, message: 'Giao dịch đã được xác nhận trước đó' };
    }

    if (payment.status !== PaymentStatus.PENDING_CASH) {
      throw new BadRequestException(
        'Giao dịch không ở trạng thái chờ xác nhận',
      );
    }

    const adminObjectId = new Types.ObjectId(adminId);
    const updated = await this.markPaymentSucceeded(
      payment._id as Types.ObjectId,
      [PaymentStatus.PENDING_CASH],
      { confirmedBy: adminObjectId, confirmedAt: new Date() },
      TransactionType.CASH_CONFIRM,
      { adminId },
      'Cash payment confirmed',
      adminObjectId,
    );

    if (!updated) {
      return { success: true, message: 'Giao dịch đã được xác nhận trước đó' };
    }
    return { success: true, message: 'Đã xác nhận thanh toán thành công' };
  }

  /**
   * Admin huỷ yêu cầu nộp tiền mặt đang chờ (vd. phụ huynh đổi sang trả
   * online). Chỉ huỷ được khi vẫn còn PENDING_CASH: không bao giờ đè lên
   * giao dịch đã được xác nhận.
   */
  async cancelCashPayment(
    paymentId: string,
    adminId: string,
    reason: string,
  ): Promise<{ success: boolean; message: string }> {
    if (!Types.ObjectId.isValid(paymentId)) {
      throw new NotFoundException('Không tìm thấy giao dịch');
    }
    const adminObjectId = new Types.ObjectId(adminId);
    const updated = await this.paymentModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(paymentId),
        method: PaymentMethod.CASH,
        status: PaymentStatus.PENDING_CASH,
      },
      {
        $set: {
          status: PaymentStatus.CANCELLED,
          failReason: `Admin huỷ yêu cầu tiền mặt: ${reason}`,
        },
      },
      { new: true },
    );

    if (!updated) {
      const existing = await this.paymentModel.findById(paymentId);
      if (!existing) throw new NotFoundException('Không tìm thấy giao dịch');
      throw new ConflictException(
        'Chỉ huỷ được yêu cầu tiền mặt đang chờ xác nhận',
      );
    }

    await this.emitPaymentStatusUpdated(updated);
    await this.logTransaction(
      updated._id as Types.ObjectId,
      TransactionType.SYSTEM,
      { reason },
      'Admin huỷ yêu cầu tiền mặt',
      adminObjectId,
    );
    await this.notifyCashCancelled(updated, reason);
    return { success: true, message: 'Đã huỷ yêu cầu nộp tiền mặt' };
  }

  async findPendingCashPayments(): Promise<Payment[]> {
    return this.paymentModel
      .find({
        method: PaymentMethod.CASH,
        status: PaymentStatus.PENDING_CASH,
      })
      .populate('studentId', 'name email studentCode')
      .populate('paidBy', 'name email')
      .sort({ createdAt: -1 });
  }

  // ==================== COMMON ====================

  /** Giao dịch của học sinh; phụ huynh thì của mình trả hoặc trả cho con. */
  private async ownFilter(
    userId: string,
    userRole: string,
  ): Promise<FilterQuery<PaymentDocument>> {
    if (userRole === UserRole.Parent) {
      const childIds = await this.getChildIdsOfParent(userId);

      const studentObjectIds = Array.from(childIds)
        .filter((id) => Types.ObjectId.isValid(id))
        .map((id) => new Types.ObjectId(id));

      return {
        $or: [
          { paidBy: new Types.ObjectId(userId) },
          ...(studentObjectIds.length > 0
            ? [{ studentId: { $in: studentObjectIds } }]
            : []),
        ],
      };
    }

    return { studentId: new Types.ObjectId(userId) };
  }

  async findByUser(userId: string, userRole: string): Promise<Payment[]> {
    return this.paymentModel
      .find(await this.ownFilter(userId, userRole))
      .sort({ createdAt: -1 });
  }

  async findPageByUser(
    userId: string,
    userRole: string,
    query: ListMyPaymentsDto,
  ): Promise<Page<Payment>> {
    return paginate(
      this.paymentModel
        .find(await this.ownFilter(userId, userRole))
        .and([searchIn(query.q, ['subjectName', 'branchName', 'receiptNo'])]),
      query,
    );
  }

  /**
   * Danh sách giao dịch cho admin, mới nhất trước.
   * Không truyền gì thì trả hết như cũ (app mobile bản cũ). from/to: ngày VN theo createdAt.
   */
  async getAllPayments(
    query: { from?: string; to?: string; limit?: number } = {},
  ): Promise<Payment[]> {
    const find = this.allPaymentsQuery(query).sort({ createdAt: -1, _id: -1 });
    if (query.limit) find.limit(query.limit);
    return find;
  }

  async getAllPaymentsPage(query: ListAllPaymentsDto): Promise<Page<Payment>> {
    return paginate(
      this.allPaymentsQuery(query).and([
        await this.paymentBranch(query.branchId),
        query.status ? { status: { $in: query.status } } : {},
        await this.paymentSearch(query.q),
      ]),
      query,
    );
  }

  private allPaymentsQuery(range: VnDateRange) {
    const createdAt = vnDateRangeFilter(range);
    return this.paymentModel
      .find(Object.keys(createdAt).length > 0 ? { createdAt } : {})
      .populate('studentId', 'name email studentCode')
      .populate('paidBy', 'name email');
  }

  /** Cùng cách xác định cơ sở với `RevenueService`: giao dịch thiếu mã thì theo học sinh. */
  private async paymentBranch(
    branchId?: string,
  ): Promise<FilterQuery<PaymentDocument>> {
    if (!branchId) return {};
    const studentIds = await this.userModel
      .distinct('_id', inBranch(branchId))
      .exec();
    return {
      $or: [
        inBranch(branchId),
        { branchId: null, studentId: { $in: studentIds } },
      ],
    };
  }

  /** Tìm theo tên, mã, email của học sinh, số biên lai hoặc một phần mã giao dịch. */
  private async paymentSearch(
    q?: string,
  ): Promise<FilterQuery<PaymentDocument>> {
    const code = q?.trim().toLowerCase();
    if (!code) return {};
    const studentIds = await this.userModel
      .distinct('_id', searchIn(q, ['name', 'studentCode', 'email']))
      .exec();
    const byCode = {
      $expr: { $regexMatch: { input: { $toString: '$_id' }, regex: code } },
    };
    return {
      $or: [
        { studentId: { $in: studentIds } },
        searchIn(q, ['receiptNo']),
        ...(/^[\da-f]+$/.test(code) ? [byCode] : []),
      ],
    };
  }

  /**
   * FIN-02: tổng quan doanh thu, tính qua RevenueService (cùng nguồn với finance dashboard
   * và admin stats). Mặc định 6 tháng gần nhất. `to` được tính trọn (khoảng [from, to]).
   * byMethod trả khoá enum thật (PAYOS/CASH/SCHOLARSHIP) và, trong 1 đợt, cả khoá cũ
   * (vnpay_test = PAYOS, cash = CASH, scholarship = SCHOLARSHIP) để client cũ không vỡ.
   */
  async getFinanceOverview(
    fromDate?: Date,
    toDate?: Date,
  ): Promise<{
    summary: {
      totalRevenue: number;
      totalPaymentsCount: number;
      vnpayRevenue: number;
      payosRevenue: number;
      cashRevenue: number;
      scholarshipRevenue: number;
      scholarshipAmount: number;
      previousPeriodRevenue?: number;
      growthRate?: number;
    };
    monthlyData: Array<{
      month: string;
      revenue: number;
      count: number;
    }>;
    byMethod: RevenueByMethod & {
      /** @deprecated FIN-02: dùng PAYOS. Gỡ sau 1 đợt deploy. */
      vnpay_test: number;
      /** @deprecated FIN-02: dùng CASH. */
      cash: number;
      /** @deprecated FIN-02: dùng SCHOLARSHIP. */
      scholarship: number;
    };
  }> {
    const now = new Date();
    const sixMonthsAgo = new Date(now);
    sixMonthsAgo.setMonth(now.getMonth() - 6);

    const from = fromDate || sixMonthsAgo;
    // Khoảng nửa mở [from, to + 1ms) = [from, to] như trước.
    const to = new Date((toDate || now).getTime() + 1);
    const range = { from, to };

    const periodDiff = to.getTime() - from.getTime();
    const previousRange = { from: new Date(from.getTime() - periodDiff), to: from };

    const [total, methods, monthly, previous, discounts] = await Promise.all([
      this.revenueService.sumRevenue(range),
      this.revenueService.revenueByMethod(range),
      this.revenueService.revenueByMonth(range),
      this.revenueService.sumRevenue(previousRange),
      this.paymentRequestsService.sumScholarshipDiscount(range),
    ]);

    const growthRate =
      previous.total > 0
        ? ((total.total - previous.total) / previous.total) * 100
        : 0;

    return {
      summary: {
        totalRevenue: total.total,
        totalPaymentsCount: total.count,
        // TODO(FIN-02): gỡ vnpayRevenue (tên cũ của payosRevenue) sau 1 đợt deploy.
        vnpayRevenue: methods.PAYOS,
        payosRevenue: methods.PAYOS,
        cashRevenue: methods.CASH,
        scholarshipRevenue: methods.SCHOLARSHIP,
        // FIN-13: học bổng giảm thẳng vào khoản thu, không sinh giao dịch. Không phải doanh thu.
        scholarshipAmount: methods.SCHOLARSHIP + discounts,
        previousPeriodRevenue: previous.total,
        growthRate: Math.round(growthRate * 100) / 100,
      },
      monthlyData: monthly,
      byMethod: {
        ...methods,
        // TODO(FIN-02): gỡ khoá cũ sau 1 đợt deploy.
        vnpay_test: methods.PAYOS,
        cash: methods.CASH,
        scholarship: methods.SCHOLARSHIP,
      },
    };
  }

  private async logTransaction(
    paymentId: Types.ObjectId,
    type: TransactionType,
    rawData: Record<string, unknown>,
    message: string,
    performedBy?: Types.ObjectId,
  ): Promise<void> {
    const transaction = new this.transactionModel({
      paymentId,
      type,
      rawData,
      message,
      performedBy,
    });
    await transaction.save();
  }

  private async emitPaymentStatusUpdated(
    payment: PaymentDocument,
  ): Promise<void> {
    try {
      const server = this.chatGateway?.server;
      if (!server) {
        return;
      }

      const targetUserIds = new Set<string>();
      if (payment.studentId) {
        targetUserIds.add(payment.studentId.toString());
      }
      if (payment.paidBy) {
        targetUserIds.add(payment.paidBy.toString());
      }

      const payload = {
        paymentId: (payment._id as Types.ObjectId).toString(),
        status: payment.status,
        method: payment.method,
        studentId: payment.studentId?.toString(),
        paidBy: payment.paidBy?.toString(),
        requestIds: payment.requestIds.map((id) => id.toString()),
        paidAt: payment.paidAt?.toISOString(),
        updatedAt: new Date().toISOString(),
      };

      targetUserIds.forEach((userId) => {
        server.to(`user_${userId}`).emit('paymentStatusUpdated', payload);
      });
    } catch (error) {
      console.error('Emit paymentStatusUpdated error:', error);
    }
  }

  // ==================== FIND BY ID (for mobile polling) ====================

  /**
   * Chỉ admin, người trả tiền, học sinh được thanh toán, hoặc phụ huynh của
   * học sinh đó mới xem được. Người khác nhận 404 (không lộ là ID có tồn tại).
   */
  async findById(id: string, actor: PaymentActor): Promise<PaymentDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Không tìm thấy giao dịch');
    }
    // Email người trả chỉ admin thấy: HS mở giao dịch PH trả hộ, hay PH khác của cùng con,
    // không được thấy email người khác.
    const payerFields =
      actor.role === UserRole.Admin ? 'name email fullName' : 'name fullName';
    const payment = await this.paymentModel
      .findById(id)
      .populate('paidBy', payerFields)
      .populate('studentId', 'name fullName')
      .exec();

    if (!payment || !(await this.canAccessPayment(payment, actor))) {
      throw new NotFoundException('Không tìm thấy giao dịch');
    }
    return payment;
  }
}
