import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Model, Types } from 'mongoose';
import { Counter, CounterDocument } from '../../common/counters/counter.schema';
import {
  isDuplicateKeyError,
  retryOnDuplicateKey,
} from '../../common/mongo/duplicate-key';
import { recordJobRun } from '../../job-runs/job-runs';
import { vnDateKey } from '../../utils/vn-time';
import {
  Payment,
  PaymentDocument,
  PaymentMethod,
  PaymentStatus,
} from '../schemas/payment.schema';

const MAX_ATTEMPTS = 3;
/** Giao dịch vừa thành công thì để chính lời gọi đó cấp số, khỏi lấy thừa một số. */
const SWEEP_AFTER_MS = 60_000;

interface ReceiptState {
  receiptNo?: string;
  receiptDue?: boolean;
  method: PaymentMethod;
  amount: number;
  succeededAt?: Date;
}

/**
 * FIN-07: cấp số biên lai BL-<năm>-<6 số> bằng bộ đếm nguyên tử, mỗi năm một bộ đếm (giờ VN, theo
 * lúc ghi nhận tiền). Mỗi giao dịch một số, không đổi, không dùng lại. Số có thể cách quãng
 * khi hai lời gọi cùng cấp cho một giao dịch.
 */
@Injectable()
export class ReceiptNumbersService {
  private readonly logger = new Logger(ReceiptNumbersService.name);

  constructor(
    @InjectModel(Payment.name)
    private readonly paymentModel: Model<PaymentDocument>,
    @InjectModel(Counter.name)
    private readonly counterModel: Model<CounterDocument>,
  ) {}

  /**
   * Số biên lai của giao dịch, chưa có thì cấp. `null`: không có biên lai (giao dịch cũ, học
   * bổng) hoặc cấp lỗi. Không bao giờ ném lỗi: tiền đã ghi nhận rồi, số thiếu được cấp nốt sau.
   */
  async ensure(paymentId: Types.ObjectId): Promise<string | null> {
    try {
      return await this.issue(paymentId);
    } catch (error) {
      this.logger.error(
        `Chưa cấp được số biên lai cho giao dịch ${String(paymentId)}: ${(error as Error).message}`,
      );
      return null;
    }
  }

  @Cron('0 5/15 * * * *', { name: 'receipt-numbers' })
  async handleMissing(): Promise<void> {
    if (process.env.DISABLE_CRON === 'true') return;
    await recordJobRun(this.paymentModel.db, 'receipt-numbers', async () => {
      await this.issueMissing();
    });
  }

  /** Cấp nốt số cho giao dịch đã nhận tiền mà lúc đó chưa cấp được. */
  async issueMissing(now: Date = new Date()): Promise<number> {
    const due = await this.paymentModel
      .find(
        {
          receiptDue: true,
          succeededAt: { $lt: new Date(now.getTime() - SWEEP_AFTER_MS) },
        },
        { _id: 1 },
      )
      .sort({ succeededAt: 1, _id: 1 })
      .lean<Array<{ _id: Types.ObjectId }>>()
      .exec();
    let issued = 0;
    for (const { _id } of due) if (await this.ensure(_id)) issued++;
    return issued;
  }

  private async issue(paymentId: Types.ObjectId): Promise<string | null> {
    const payment = await this.read(paymentId);
    if (!payment) return null;
    if (payment.receiptNo) return payment.receiptNo;
    if (!payment.receiptDue) return null;
    if (
      ![PaymentMethod.PAYOS, PaymentMethod.CASH].includes(payment.method) ||
      payment.amount <= 0
    ) {
      await this.paymentModel
        .updateOne({ _id: paymentId }, { $unset: { receiptDue: 1 } })
        .exec();
      return null;
    }

    const year = vnDateKey(payment.succeededAt ?? new Date()).slice(0, 4);
    for (let attempt = 1; ; attempt++) {
      const receiptNo = await this.next(year);
      try {
        const { modifiedCount } = await this.paymentModel
          .updateOne(
            { _id: paymentId, receiptNo: null },
            { $set: { receiptNo }, $unset: { receiptDue: 1 } },
          )
          .exec();
        if (modifiedCount > 0) return receiptNo;
        // Lời gọi khác vừa cấp xong: dùng số đó.
        return (await this.read(paymentId))?.receiptNo ?? null;
      } catch (error) {
        if (!isDuplicateKeyError(error) || attempt >= MAX_ATTEMPTS) throw error;
        await this.syncWithExisting(year); // bộ đếm tụt lại, vd sau khi khôi phục dữ liệu
      }
    }
  }

  private read(paymentId: Types.ObjectId): Promise<ReceiptState | null> {
    return this.paymentModel
      .findOne({ _id: paymentId, status: PaymentStatus.SUCCESS })
      .select('receiptNo +receiptDue method amount succeededAt')
      .lean<ReceiptState | null>()
      .exec();
  }

  private async next(year: string): Promise<string> {
    let seq = await this.increment(year);
    if (seq === null) {
      await this.syncWithExisting(year);
      seq = await this.increment(year);
    }
    if (seq === null) throw new Error(`Không tạo được bộ đếm năm ${year}`);
    return `BL-${year}-${String(seq).padStart(6, '0')}`;
  }

  private async increment(year: string): Promise<number | null> {
    const doc = await this.counterModel
      .findOneAndUpdate(
        { _id: `receipt:${year}` },
        { $inc: { seq: 1 } },
        { new: true },
      )
      .lean<{ seq: number } | null>()
      .exec();
    return doc?.seq ?? null;
  }

  /** Đưa bộ đếm lên ít nhất bằng số lớn nhất đã cấp trong năm, không bao giờ lùi. */
  private async syncWithExisting(year: string): Promise<void> {
    const last = await this.paymentModel
      .findOne(
        { receiptNo: { $regex: `^BL-${year}-\\d{6}$` } },
        { receiptNo: 1 },
      )
      .sort({ receiptNo: -1 })
      .lean<{ receiptNo: string } | null>()
      .exec();
    const max = Number(last?.receiptNo.slice(-6) ?? 0);
    await retryOnDuplicateKey(() =>
      this.counterModel
        .updateOne(
          { _id: `receipt:${year}` },
          { $max: { seq: max } },
          { upsert: true },
        )
        .exec(),
    );
  }
}
