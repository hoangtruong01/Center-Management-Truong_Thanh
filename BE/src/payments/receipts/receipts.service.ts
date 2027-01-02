import { ConflictException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  StudentPaymentRequest,
  StudentPaymentRequestDocument,
} from '../../payment-requests/schemas/student-payment-request.schema';
import { Branch, BranchDocument } from '../../branches/schemas/branch.schema';
import { User, UserDocument } from '../../users/schemas/user.schema';
import {
  Payment,
  PaymentDocument,
  PaymentMethod,
} from '../schemas/payment.schema';
import { ReceiptNumbersService } from './receipt-numbers.service';
import { vndInWords } from './vnd-in-words';

const DEFAULT_CENTER_NAME = 'Giáo dục Trường Thành';
const DEFAULT_HOTLINE = '0943 459 221 – 0982 938 316';

export interface ReceiptItem {
  title: string;
  className: string | null;
  amount: number;
}

/** Trả về của GET /payments/:id/receipt. Không có thì `null`, giao diện bỏ dòng đó. */
export interface Receipt {
  receiptNo: string;
  centerName: string;
  branchName: string | null;
  /** Địa chỉ admin nhập ở mục Cơ sở. */
  address: string | null;
  hotline: string | null;
  student: { name: string | null; code: string | null };
  /** Tổng `amount` của các dòng bằng `amount` của biên lai. */
  items: ReceiptItem[];
  method: PaymentMethod;
  paidAt: Date | null;
  /** Người xác nhận, chỉ có khi trả tiền mặt. */
  collectedBy: string | null;
  amount: number;
  amountInWords: string;
  refundedAmount: number | null;
  refundedAt: Date | null;
}

type ChargeRow = Pick<
  StudentPaymentRequest,
  'title' | 'className' | 'finalAmount' | 'studentName' | 'studentCode'
>;

const env = (name: string) => process.env[name]?.trim() || null;
const sum = (items: ReceiptItem[]) =>
  items.reduce((total, item) => total + item.amount, 0);

/** FIN-07: nội dung biên lai. Quyền xem kiểm ở nơi gọi, như GET /payments/:id. */
@Injectable()
export class ReceiptsService {
  constructor(
    @InjectModel(Payment.name)
    private readonly paymentModel: Model<PaymentDocument>,
    @InjectModel(StudentPaymentRequest.name)
    private readonly chargeModel: Model<StudentPaymentRequestDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Branch.name)
    private readonly branchModel: Model<BranchDocument>,
    private readonly numbers: ReceiptNumbersService,
  ) {}

  async get(paymentId: Types.ObjectId): Promise<Receipt> {
    const receiptNo = await this.numbers.ensure(paymentId);
    const payment = receiptNo
      ? await this.paymentModel
          .findById(paymentId)
          .select('+receiptItems')
          .lean<(Payment & { _id: Types.ObjectId }) | null>()
          .exec()
      : null;
    if (!receiptNo || !payment) {
      throw new ConflictException({
        statusCode: 409,
        code: 'RECEIPT_NOT_AVAILABLE',
        message: 'Giao dịch này không có biên lai',
      });
    }

    const isCash = payment.method === PaymentMethod.CASH;
    const [student, collector, charges, branch] = await Promise.all([
      this.userOf(payment.studentId),
      isCash ? this.userOf(payment.confirmedBy) : null,
      this.chargeModel
        .find({ _id: { $in: payment.requestIds } })
        .sort({ _id: 1 })
        .lean<ChargeRow[]>()
        .exec(),
      payment.branchId
        ? this.branchModel
            .findById(payment.branchId, { address: 1 })
            .lean<{ address?: string } | null>()
            .exec()
        : null,
    ]);
    const refunded = (payment.refundedAmount ?? 0) > 0;
    return {
      receiptNo,
      centerName: env('CENTER_NAME') ?? DEFAULT_CENTER_NAME,
      branchName: payment.branchName || null,
      address: branch?.address?.trim() || null,
      hotline: env('CENTER_HOTLINE') ?? DEFAULT_HOTLINE,
      student: {
        name: student?.name || charges[0]?.studentName || null,
        code: student?.studentCode || charges[0]?.studentCode || null,
      },
      items: this.itemsOf(payment, charges),
      method: payment.method,
      paidAt: payment.paidAt ?? null,
      collectedBy: collector?.name || null,
      amount: payment.amount,
      amountInWords: vndInWords(payment.amount),
      refundedAmount: refunded ? payment.refundedAmount! : null,
      refundedAt: refunded ? (payment.refundedAt ?? null) : null,
    };
  }

  /**
   * Dùng bản chụp lúc tạo giao dịch. Giao dịch tạo trước khi có biên lai thì lấy từ khoản phí;
   * khoản phí đã đổi số tiền sau đó thì gộp thành một dòng để tổng vẫn bằng số đã thu.
   */
  private itemsOf(payment: Payment, charges: ChargeRow[]): ReceiptItem[] {
    const saved = (payment.receiptItems ?? []).map((item) => ({
      title: item.title,
      className: item.className || null,
      amount: item.amount,
    }));
    if (saved.length > 0 && sum(saved) === payment.amount) return saved;

    const items = charges.map((charge) => ({
      title: charge.title,
      className: charge.className || null,
      amount: charge.finalAmount,
    }));
    if (items.length > 0 && sum(items) === payment.amount) return items;

    const join = (values: Array<string | null>) =>
      [...new Set(values.filter(Boolean))].join(', ');
    return [
      {
        title: join(items.map((i) => i.title)) || 'Học phí',
        className: join(items.map((i) => i.className)) || null,
        amount: payment.amount,
      },
    ];
  }

  private userOf(id?: Types.ObjectId) {
    return id
      ? this.userModel
          .findById(id, { name: 1, studentCode: 1 })
          .lean<{ name?: string; studentCode?: string } | null>()
          .exec()
      : null;
  }
}
