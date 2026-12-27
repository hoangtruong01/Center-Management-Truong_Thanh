import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, PipelineStage } from 'mongoose';
import {
  Payment,
  PaymentDocument,
  PaymentMethod,
  PaymentStatus,
} from '../payments/schemas/payment.schema';
import { branchIdVariants } from '../utils/branch-id';
import { VN_TIME_ZONE } from '../utils/vn-time';

/** Khoảng thời gian nửa mở [from, to). */
export interface RevenueRange {
  from: Date;
  to: Date;
}

export interface RevenueByMethod {
  PAYOS: number;
  CASH: number;
  SCHOLARSHIP: number;
}

/** Đếm giao dịch còn giữ tiền (bỏ giao dịch đã hoàn toàn bộ). */
const COUNT_KEPT = { $sum: { $cond: [{ $gt: ['$netAmount', 0] }, 1, 0] } };

/**
 * FIN-02: MỘT nguồn tính doanh thu cho finance-overview, finance dashboard và admin stats.
 *
 * Doanh thu = tổng tiền thật đã vào:
 * - status = success;
 * - không tính giao dịch thử (FAKE) và giao dịch đang chờ đối soát (trả trùng, tiền về cho
 *   khoản đã huỷ: needsReconciliation = true);
 * - học bổng (SCHOLARSHIP) không phải tiền vào: không cộng vào doanh thu, trả riêng.
 * - tiền đã hoàn khi đối soát (refundedAmount) trừ khỏi doanh thu, vào đúng tháng thu tiền;
 *   hoàn toàn bộ thì không tính vào số giao dịch.
 * Ngày ghi nhận = paidAt, thiếu thì createdAt. Mọi mốc tháng/năm theo giờ Việt Nam.
 * Lọc cơ sở: ưu tiên payment.branchId (snapshot lúc thu), không có thì theo User.branchId của
 * học sinh; khớp cả dạng ObjectId lẫn chuỗi.
 */
@Injectable()
export class RevenueService {
  constructor(
    @InjectModel(Payment.name)
    private readonly paymentModel: Model<PaymentDocument>,
  ) {}

  /** Điều kiện $match chuẩn. `methods`: mặc định mọi phương thức là tiền thật (không FAKE, không SCHOLARSHIP). */
  revenueMatch(
    range: RevenueRange,
    methods: PaymentMethod[] = [PaymentMethod.PAYOS, PaymentMethod.CASH],
  ): FilterQuery<PaymentDocument> {
    const window = { $gte: range.from, $lt: range.to };
    return {
      status: PaymentStatus.SUCCESS,
      needsReconciliation: { $ne: true },
      // Dữ liệu cũ có thể thiếu method: coi là tiền thật (chỉ loại khi chắc chắn FAKE/SCHOLARSHIP).
      method: {
        $nin: Object.values(PaymentMethod).filter((m) => !methods.includes(m)),
      },
      $or: [
        { paidAt: window },
        { paidAt: null, createdAt: window },
      ],
    };
  }

  /** $match khoảng thời gian (trước $lookup cho nhanh) → lọc cơ sở → effectiveDate. */
  pipeline(
    range: RevenueRange,
    branchId?: string,
    methods?: PaymentMethod[],
  ): PipelineStage[] {
    const stages: PipelineStage[] = [
      { $match: this.revenueMatch(range, methods) },
    ];
    if (branchId && branchId !== 'ALL') {
      stages.push(
        {
          $lookup: {
            from: 'users',
            localField: 'studentId',
            foreignField: '_id',
            as: 'student',
            // Không dùng localField + pipeline (cần MongoDB ≥ 5.0, chưa rõ phiên bản Atlas).
          },
        },
        { $unwind: { path: '$student', preserveNullAndEmptyArrays: true } },
        {
          $match: {
            $expr: {
              $in: [
                { $ifNull: ['$branchId', '$student.branchId'] },
                branchIdVariants(branchId),
              ],
            },
          },
        },
      );
    }
    stages.push({
      $addFields: {
        effectiveDate: { $ifNull: ['$paidAt', '$createdAt'] },
        netAmount: {
          $subtract: ['$amount', { $ifNull: ['$refundedAmount', 0] }],
        },
      },
    });
    return stages;
  }

  async sumRevenue(
    range: RevenueRange,
    branchId?: string,
  ): Promise<{ total: number; count: number }> {
    const [row] = await this.paymentModel.aggregate<{
      total: number;
      count: number;
    }>([
      ...this.pipeline(range, branchId),
      { $group: { _id: null, total: { $sum: '$netAmount' }, count: COUNT_KEPT } },
    ]);
    return { total: row?.total ?? 0, count: row?.count ?? 0 };
  }

  /** Theo phương thức, khoá đúng enum lưu trong DB. SCHOLARSHIP chỉ để tham khảo, không phải doanh thu. */
  async revenueByMethod(
    range: RevenueRange,
    branchId?: string,
  ): Promise<RevenueByMethod> {
    const rows = await this.paymentModel.aggregate<{
      _id: string;
      revenue: number;
    }>([
      ...this.pipeline(range, branchId, [
        PaymentMethod.PAYOS,
        PaymentMethod.CASH,
        PaymentMethod.SCHOLARSHIP,
      ]),
      { $group: { _id: '$method', revenue: { $sum: '$netAmount' } } },
    ]);
    const out: RevenueByMethod = { PAYOS: 0, CASH: 0, SCHOLARSHIP: 0 };
    for (const r of rows) {
      // Dữ liệu cũ thiếu method được tính vào doanh thu nhưng không biết kênh: không gán.
      if (r._id in out) out[r._id as keyof RevenueByMethod] = r.revenue;
    }
    return out;
  }

  /** Doanh thu theo tháng "YYYY-MM" (giờ VN), chỉ những tháng có dữ liệu, tăng dần. */
  async revenueByMonth(
    range: RevenueRange,
    branchId?: string,
  ): Promise<Array<{ month: string; revenue: number; count: number }>> {
    const rows = await this.paymentModel.aggregate<{
      _id: string;
      revenue: number;
      count: number;
    }>([
      ...this.pipeline(range, branchId),
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m',
              date: '$effectiveDate',
              timezone: VN_TIME_ZONE,
            },
          },
          revenue: { $sum: '$netAmount' },
          count: COUNT_KEPT,
        },
      },
      { $sort: { _id: 1 } },
    ]);
    return rows.map((r) => ({ month: r._id, revenue: r.revenue, count: r.count }));
  }

  /** Doanh thu theo môn (snapshot subjectName trên giao dịch). */
  async revenueBySubject(
    range: RevenueRange,
    branchId?: string,
  ): Promise<Array<{ subject: string; amount: number }>> {
    const rows = await this.paymentModel.aggregate<{
      _id: string;
      amount: number;
    }>([
      ...this.pipeline(range, branchId),
      { $group: { _id: '$subjectName', amount: { $sum: '$netAmount' } } },
      { $match: { _id: { $nin: [null, ''] } } },
      { $sort: { amount: -1 } },
    ]);
    return rows.map((r) => ({
      subject: r._id || 'Không xác định',
      amount: Math.round(r.amount),
    }));
  }
}
