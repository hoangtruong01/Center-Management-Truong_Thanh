import { Injectable, BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Expense, ExpenseDocument } from '../expenses/schemas/expense.schema';
import {
  ClassPaymentRequest,
  ClassPaymentRequestDocument,
  ClassPaymentRequestStatus,
} from '../payment-requests/schemas/class-payment-request.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestDocument,
} from '../payment-requests/schemas/student-payment-request.schema';
import {
  overdueDebtByClassRequest,
  riskWithOverdue,
} from '../payment-requests/overdue-debt';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import {
  TeacherPayout,
  TeacherPayoutDocument,
  PayoutStatus,
} from './schemas/teacher-payout.schema';
import { NotificationsService } from '../notifications/notifications.service';
import { RevenueService } from './revenue.service';
import { startOfYearVN, VN_TIME_ZONE } from '../utils/vn-time';
import { isDuplicateKeyError } from '../utils/mongo-errors';
import { User, UserDocument } from '../users/schemas/user.schema';
import { UserRole } from '../common/enums/role.enum';
import { UserStatus } from '../common/enums/user-status.enum';
import { NOT_FOUND_MESSAGE, idVariantsOf } from '../common/authz';

interface MonthlyData {
  month: number;
  revenue: number;
  expense: number;
  profit: number;
}

export interface DashboardResponse {
  branchId: string;
  year: number;
  summary: {
    totalRevenue: number;
    totalExpense: number;
    profit: number;
  };
  chart: {
    revenueByMonth: Array<{ month: number; amount: number }>;
    expenseByMonth: Array<{ month: number; amount: number }>;
  };
  revenueBySubject: Array<{ subject: string; amount: number }>;
  detailByMonth: MonthlyData[];
}

export interface ClassFinancialHealthItem {
  classRequestId: string;
  classId: string;
  className: string;
  classSubject?: string;
  status: string;
  dueDate?: Date;
  totalStudents: number;
  paidCount: number;
  waivedCount: number;
  /** Số đã đóng trên số em phải đóng (không tính em được miễn). */
  paidRate: number;
  snapshot: {
    listedRevenue: number;
    scholarshipDiscountTotal: number;
    scholarshipDiscountRatio: number;
    estimatedRevenue: number;
    estimatedCost: number;
    projectedProfit: number;
    collectedRevenue: number;
    outstandingAmount: number;
    overdueDebtAmount: number;
    actualCollectionRate: number;
    actualProfit: number;
    minProfitTarget: number;
    riskLevel: 'green' | 'yellow' | 'red';
    isCapExceeded: boolean;
  };
}

@Injectable()
export class FinanceService {
  private readonly logger = new Logger(FinanceService.name);

  constructor(
    @InjectModel(Expense.name) private expenseModel: Model<ExpenseDocument>,
    @InjectModel(ClassPaymentRequest.name)
    private classRequestModel: Model<ClassPaymentRequestDocument>,
    @InjectModel(StudentPaymentRequest.name)
    private studentRequestModel: Model<StudentPaymentRequestDocument>,
    @InjectModel(ClassEntity.name)
    private classModel: Model<ClassDocument>,
    @InjectModel(TeacherPayout.name)
    private payoutModel: Model<TeacherPayoutDocument>,
    @InjectModel(User.name)
    private userModel: Model<UserDocument>,
    private readonly notificationsService: NotificationsService,
    private readonly revenueService: RevenueService,
  ) {}

  /**
   * Báo lương chỉ cho giáo viên đang hoạt động, đúng lớp GV đó dạy.
   * Không khớp => 404 như AccessPolicy (không nói rõ sai GV hay sai lớp).
   */
  private async assertTeacherOfClass(teacherId: string, classId: string): Promise<void> {
    const teacher = await this.userModel
      .exists({
        _id: new Types.ObjectId(teacherId),
        role: UserRole.Teacher,
        status: UserStatus.Active,
      })
      .exec();
    if (!teacher) throw new NotFoundException(NOT_FOUND_MESSAGE);
    // aggregate để so được cả teacherId lưu dạng chuỗi (dữ liệu cũ)
    const [cls] = await this.classModel
      .aggregate<{ _id: Types.ObjectId }>([
        {
          $match: {
            _id: new Types.ObjectId(classId),
            teacherId: { $in: idVariantsOf([teacherId]) },
          },
        },
        { $project: { _id: 1 } },
        { $limit: 1 },
      ])
      .exec();
    if (!cls) throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  async getDashboard(
    branchId: string,
    year: number,
  ): Promise<DashboardResponse> {
    // Validate inputs
    if (!year || year < 2000 || year > 2100) {
      throw new BadRequestException('Năm không hợp lệ');
    }

    if (!branchId) {
      throw new BadRequestException('branchId là bắt buộc');
    }

    // Date range cho year
    // FIN-02: cả năm theo giờ VN, khoảng nửa mở [1/1 00:00, 1/1 năm sau 00:00)
    const startDate = startOfYearVN(year);
    const endDate = startOfYearVN(year + 1);

    // 1. Aggregate Revenue by Month
    const revenueByMonthData = await this.aggregateRevenueByMonth(
      branchId,
      startDate,
      endDate,
    );

    // 2. Aggregate Expense by Month
    const expenseByMonthData = await this.aggregateExpenseByMonth(
      branchId,
      startDate,
      endDate,
    );

    // 3. Revenue by Subject (optional, không crash nếu lỗi)
    let revenueBySubject: Array<{ subject: string; amount: number }> = [];
    try {
      revenueBySubject = await this.aggregateRevenueBySubject(
        branchId,
        startDate,
        endDate,
      );
    } catch (error) {
      console.warn('Could not aggregate revenue by subject:', error.message);
      revenueBySubject = [];
    }

    // 4. Normalize to 12 months & calculate totals
    const detailByMonth = this.mergeMonthlyData(
      revenueByMonthData,
      expenseByMonthData,
    );

    const totalRevenue = detailByMonth.reduce((sum, m) => sum + m.revenue, 0);
    const totalExpense = detailByMonth.reduce((sum, m) => sum + m.expense, 0);
    const profit = totalRevenue - totalExpense;

    return {
      branchId,
      year,
      summary: {
        totalRevenue,
        totalExpense,
        profit,
      },
      chart: {
        revenueByMonth: detailByMonth.map((m) => ({
          month: m.month,
          amount: m.revenue,
        })),
        expenseByMonth: detailByMonth.map((m) => ({
          month: m.month,
          amount: m.expense,
        })),
      },
      revenueBySubject,
      detailByMonth,
    };
  }

  /**
   * FIN-02: doanh thu theo tháng (1..12) qua RevenueService (cùng nguồn với finance-overview
   * và admin stats), tháng theo giờ VN. Khoảng nửa mở [startDate, endDate).
   */
  private async aggregateRevenueByMonth(
    branchId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<Array<{ month: number; amount: number }>> {
    const rows = await this.revenueService.revenueByMonth(
      { from: startDate, to: endDate },
      branchId,
    );
    return rows.map((r) => ({ month: Number(r.month.slice(5, 7)), amount: r.revenue }));
  }

  /** Chi phí theo tháng (1..12) theo giờ VN, khoảng nửa mở [startDate, endDate). */
  private async aggregateExpenseByMonth(
    branchId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<Array<{ month: number; amount: number }>> {
    const matchStage: Record<string, unknown> = {
      expenseDate: { $gte: startDate, $lt: endDate },
    };

    // Filter by branch if not ALL
    if (branchId !== 'ALL') {
      matchStage.branchId = new Types.ObjectId(branchId);
    }

    const result = await this.expenseModel.aggregate([
      { $match: matchStage },
      {
        $group: {
          // FIN-02: tháng theo giờ VN (chi phí lúc 00:30 ngày 1 giờ VN thuộc tháng đó)
          _id: { $month: { date: '$expenseDate', timezone: VN_TIME_ZONE } },
          amount: { $sum: '$amount' },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    return result.map((r) => ({
      month: r._id,
      amount: r.amount,
    }));
  }

  /** FIN-02: doanh thu theo môn, qua RevenueService. Khoảng nửa mở [startDate, endDate). */
  private async aggregateRevenueBySubject(
    branchId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<Array<{ subject: string; amount: number }>> {
    return this.revenueService.revenueBySubject(
      { from: startDate, to: endDate },
      branchId,
    );
  }

  private mergeMonthlyData(
    revenue: Array<{ month: number; amount: number }>,
    expense: Array<{ month: number; amount: number }>,
  ): MonthlyData[] {
    const merged: MonthlyData[] = [];

    // Create map for quick lookup
    const revenueMap = new Map(revenue.map((r) => [r.month, r.amount]));
    const expenseMap = new Map(expense.map((e) => [e.month, e.amount]));

    // Fill all 12 months
    for (let month = 1; month <= 12; month++) {
      const rev = revenueMap.get(month) || 0;
      const exp = expenseMap.get(month) || 0;

      merged.push({
        month,
        revenue: rev,
        expense: exp,
        profit: rev - exp,
      });
    }

    return merged;
  }

  async getClassFinancialHealth(
    branchId: string,
    risk?: 'all' | 'green' | 'yellow' | 'red',
  ): Promise<ClassFinancialHealthItem[]> {
    const query: any = {
      status: {
        $in: [
          ClassPaymentRequestStatus.ACTIVE,
          ClassPaymentRequestStatus.PENDING_EXCEPTION,
        ],
      },
      financialSnapshot: { $ne: null },
    };

    if (branchId !== 'ALL') {
      const classes = await this.classModel
        .find({ branchId: new Types.ObjectId(branchId) })
        .select('_id')
        .lean();
      query.classId = { $in: classes.map((c) => c._id) };
    }

    const items = await this.classRequestModel
      .find(query)
      .sort({ createdAt: -1 })
      .lean();

    // FIN-12: nợ quá hạn tính lúc đọc, không dùng số lưu trong snapshot.
    const overdue = await overdueDebtByClassRequest(
      this.studentRequestModel,
      items.map((i) => i._id),
    );

    const riskOrder: Record<'green' | 'yellow' | 'red', number> = {
      green: 1,
      yellow: 2,
      red: 3,
    };

    const itemsWithPayout = await Promise.all(
      items.map(async (item) => {
        const overdueDebtAmount = overdue.get(item._id.toString()) ?? 0;
        const waivedCount = item.waivedCount ?? 0;
        const payers = item.totalStudents - waivedCount;
        const paidRate =
          payers > 0 ? item.paidCount / payers : Number(waivedCount > 0);

        const payout = await this.payoutModel
          .findOne({
            classId: item.classId,
            blockNumber: Math.ceil(item.paidCount / 10),
          })
          .lean();

        return {
          classRequestId: item._id.toString(),
          classId: item.classId.toString(),
          className: item.className,
          classSubject: item.classSubject,
          status: item.status,
          dueDate: item.dueDate,
          totalStudents: item.totalStudents,
          paidCount: item.paidCount,
          waivedCount,
          paidRate,
          payoutStatus: payout?.status || 'unpaid',
          snapshot: {
            listedRevenue: item.financialSnapshot?.listedRevenue || 0,
            scholarshipDiscountTotal:
              item.financialSnapshot?.scholarshipDiscountTotal || 0,
            scholarshipDiscountRatio:
              item.financialSnapshot?.scholarshipDiscountRatio || 0,
            estimatedRevenue: item.financialSnapshot?.estimatedRevenue || 0,
            estimatedCost: item.financialSnapshot?.estimatedCost || 0,
            projectedProfit: item.financialSnapshot?.projectedProfit || 0,
            collectedRevenue: item.financialSnapshot?.collectedRevenue || 0,
            outstandingAmount: item.financialSnapshot?.outstandingAmount || 0,
            overdueDebtAmount,
            actualCollectionRate:
              item.financialSnapshot?.actualCollectionRate || 0,
            actualProfit: item.financialSnapshot?.actualProfit || 0,
            minProfitTarget: item.financialSnapshot?.minProfitTarget || 0,
            riskLevel: riskWithOverdue(
              item.financialSnapshot?.riskLevel || 'green',
              overdueDebtAmount,
            ),
            isCapExceeded: Boolean(item.financialSnapshot?.isCapExceeded),
          },
        };
      }),
    );

    // Lọc sau khi tính, vì mức rủi ro phụ thuộc nợ quá hạn của hôm nay.
    const matched =
      risk && risk !== 'all'
        ? itemsWithPayout.filter((i) => i.snapshot.riskLevel === risk)
        : itemsWithPayout;
    return matched.sort((a, b) => {
      const riskDiff =
        riskOrder[b.snapshot.riskLevel] - riskOrder[a.snapshot.riskLevel];
      if (riskDiff !== 0) return riskDiff;
      return b.snapshot.overdueDebtAmount - a.snapshot.overdueDebtAmount;
    });
  }

  async notifyTeacherPayout(
    adminId: string,
    teacherId: string,
    classId: string,
    blockNumber: number,
    amount: number,
  ) {
    await this.assertTeacherOfClass(teacherId, classId);

    const filter = {
      teacherId: new Types.ObjectId(teacherId),
      classId: new Types.ObjectId(classId),
      blockNumber,
    };

    // 1. Đã báo đợt này với đúng số tiền này rồi => không đổi gì, không báo lại:
    //    - GV đã xác nhận nhận tiền: giữ trạng thái CONFIRMED (trước đây bị đưa về NOTIFIED).
    //    - GV chưa xác nhận: admin bấm trùng, bỏ qua.
    const existing = await this.payoutModel.findOne(filter).exec();
    if (existing && existing.amount === amount) return existing;

    // 2. Báo lần đầu, hoặc số tiền thay đổi => NOTIFIED để GV xác nhận lại đúng số mới
    //    (kể cả khi đã xác nhận số cũ); bỏ ngày xác nhận cũ.
    const paymentDate = new Date();
    const update = {
      $set: { amount, status: PayoutStatus.NOTIFIED, paymentDate },
      $unset: { confirmationDate: 1 },
    };
    let payout: TeacherPayoutDocument | null;
    try {
      payout = await this.payoutModel
        .findOneAndUpdate(filter, update, { upsert: true, new: true })
        .exec();
    } catch (error) {
      // 2 request báo lần đầu chạy song song: request sau cập nhật bản ghi đã có
      if (!isDuplicateKeyError(error)) throw error;
      payout = await this.payoutModel.findOneAndUpdate(filter, update, { new: true }).exec();
    }
    if (!payout) throw new BadRequestException('Không lưu được thông tin lương');

    // 3. Báo giáo viên. dedupeKey payout:* để push chỉ hiện câu chung (không lộ số tiền
    // trên màn hình khoá); thêm số tiền và thời điểm báo để mỗi lần đổi số tiền là 1 thông
    // báo mới (kể cả đổi về số cũ).
    try {
      await this.notificationsService.createOnce(
        {
          userId: teacherId,
          title: '💰 Thông báo nhận lương (Tiền mặt)',
          body: `Chào thầy/cô, lương đợt ${blockNumber} của lớp đã có (Số tiền: ${amount.toLocaleString('vi-VN')} VNĐ). Thầy/cô vui lòng gặp Admin nhận tiền mặt và ấn "Xác nhận" trên app sau khi đã nhận đủ.`,
          type: 'info',
          link: '/payroll',
        },
        `payout:${payout._id.toString()}:${amount}:${paymentDate.getTime()}`,
      );
    } catch (error) {
      this.logger.warn(
        `Không tạo được thông báo lương ${payout._id.toString()}: ${(error as Error).message}`,
      );
    }

    return payout;
  }

  async confirmTeacherPayout(payoutId: string, teacherId: string) {
    const payout = await this.payoutModel.findOne({
      _id: new Types.ObjectId(payoutId),
      teacherId: new Types.ObjectId(teacherId),
    });

    if (!payout) {
      throw new BadRequestException('Không tìm thấy yêu cầu thanh toán');
    }

    if (payout.status === PayoutStatus.CONFIRMED) {
      throw new BadRequestException('Bạn đã xác nhận thanh toán này rồi');
    }

    payout.status = PayoutStatus.CONFIRMED;
    payout.confirmationDate = new Date();
    await payout.save();

    return payout;
  }

  async getTeacherPayouts(teacherId: string) {
    return this.payoutModel
      .find({ teacherId: new Types.ObjectId(teacherId) })
      .populate('classId', 'name')
      .sort({ createdAt: -1 })
      .lean();
  }

  async getWeeklyClassFinancialReport(branchId: string): Promise<{
    generatedAt: string;
    branchId: string;
    summary: {
      totalClasses: number;
      red: number;
      yellow: number;
      green: number;
      totalOutstanding: number;
      totalOverdueDebt: number;
    };
    topRisks: Array<{
      classRequestId: string;
      className: string;
      riskLevel: 'green' | 'yellow' | 'red';
      outstandingAmount: number;
      overdueDebtAmount: number;
      actualProfit: number;
      minProfitTarget: number;
      isCapExceeded: boolean;
    }>;
  }> {
    const health = await this.getClassFinancialHealth(branchId, 'all');

    const red = health.filter((h) => h.snapshot.riskLevel === 'red').length;
    const yellow = health.filter(
      (h) => h.snapshot.riskLevel === 'yellow',
    ).length;
    const green = health.filter((h) => h.snapshot.riskLevel === 'green').length;

    const totalOutstanding = health.reduce(
      (sum, h) => sum + h.snapshot.outstandingAmount,
      0,
    );
    const totalOverdueDebt = health.reduce(
      (sum, h) => sum + h.snapshot.overdueDebtAmount,
      0,
    );

    const riskOrder: Record<'green' | 'yellow' | 'red', number> = {
      green: 1,
      yellow: 2,
      red: 3,
    };

    const topRisks = [...health]
      .sort((a, b) => {
        const riskDiff =
          riskOrder[b.snapshot.riskLevel] - riskOrder[a.snapshot.riskLevel];
        if (riskDiff !== 0) return riskDiff;
        return b.snapshot.overdueDebtAmount - a.snapshot.overdueDebtAmount;
      })
      .slice(0, 10)
      .map((h) => ({
        classRequestId: h.classRequestId,
        className: h.className,
        riskLevel: h.snapshot.riskLevel,
        outstandingAmount: h.snapshot.outstandingAmount,
        overdueDebtAmount: h.snapshot.overdueDebtAmount,
        actualProfit: h.snapshot.actualProfit,
        minProfitTarget: h.snapshot.minProfitTarget,
        isCapExceeded: h.snapshot.isCapExceeded,
      }));

    return {
      generatedAt: new Date().toISOString(),
      branchId,
      summary: {
        totalClasses: health.length,
        red,
        yellow,
        green,
        totalOutstanding,
        totalOverdueDebt,
      },
      topRisks,
    };
  }
}
