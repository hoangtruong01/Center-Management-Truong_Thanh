import { Model, Types } from 'mongoose';
import { vnDateKey, vnDateTime } from '../utils/vn-time';
import type { FinancialRiskLevel } from './schemas/class-payment-request.schema';
import {
  StudentPaymentRequestDocument,
  StudentPaymentRequestStatus,
} from './schemas/student-payment-request.schema';

/**
 * FIN-12: một định nghĩa "nợ quá hạn" cho sức khoẻ lớp, danh sách khoản thu và báo cáo công nợ.
 * Quá hạn = khoản chưa trả, chưa huỷ và đã qua HẾT ngày đến hạn theo giờ Việt Nam (đến hạn
 * hôm nay thì chưa quá hạn). Luôn tính lúc đọc: số lưu trong financialSnapshot chỉ đổi khi có
 * người trả tiền nên không dùng để hiển thị.
 */
export const UNPAID_STATUSES = [
  StudentPaymentRequestStatus.PENDING,
  StudentPaymentRequestStatus.OVERDUE,
];

/** Khoản có dueDate trước mốc này là quá hạn: 00:00 hôm nay theo giờ VN. */
export function overdueCutoff(now: Date = new Date()): Date {
  return vnDateTime(vnDateKey(now));
}

export function isOverdueDebt(
  request: { status: StudentPaymentRequestStatus; dueDate?: Date | null },
  now: Date = new Date(),
): boolean {
  return (
    UNPAID_STATUSES.includes(request.status) &&
    !!request.dueDate &&
    request.dueDate < overdueCutoff(now)
  );
}

/** Lớp còn nợ quá hạn thì không được xếp "xanh". Các mức khác giữ nguyên. */
export function riskWithOverdue(
  level: FinancialRiskLevel,
  overdueDebtAmount: number,
): FinancialRiskLevel {
  return level === 'green' && overdueDebtAmount > 0 ? 'yellow' : level;
}

/** Tổng nợ quá hạn theo khoản thu lớp (id dạng chuỗi). Không có nợ quá hạn thì không có khoá. */
export async function overdueDebtByClassRequest(
  model: Model<StudentPaymentRequestDocument>,
  classRequestIds: Types.ObjectId[],
  now: Date = new Date(),
): Promise<Map<string, number>> {
  if (classRequestIds.length === 0) return new Map();
  const rows = await model.aggregate<{ _id: Types.ObjectId; amount: number }>([
    {
      $match: {
        classPaymentRequestId: { $in: classRequestIds },
        status: { $in: UNPAID_STATUSES },
        dueDate: { $lt: overdueCutoff(now) },
      },
    },
    { $group: { _id: '$classPaymentRequestId', amount: { $sum: '$finalAmount' } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.amount]));
}
