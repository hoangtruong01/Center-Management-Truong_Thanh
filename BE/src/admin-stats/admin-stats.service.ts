import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { RevenueService } from '../finance/revenue.service';
import { startOfMonthVN, vnYearMonth } from '../utils/vn-time';
import { User, UserDocument } from '../users/schemas/user.schema';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import { Attendance, AttendanceDocument } from '../attendance/schemas/attendance.schema';
import { Grade, GradeDocument } from '../grades/schemas/grade.schema';
import { NOT_ARCHIVED } from '../common/archive/archive';
import { UserRole } from '../common/enums/role.enum';
import { Session, SessionDocument } from '../sessions/schemas/session.schema';
import { SessionStatus } from '../sessions/dto/create-session.dto';

export interface OverviewStats {
  students: {
    total: number;
    newThisMonth: number;
    trend: string;
  };
  teachers: {
    total: number;
    active: number;
  };
  classes: {
    total: number;
    active: number;
  };
  revenue: {
    thisMonth: number;
    lastMonth: number;
    trend: string;
  };
}

export interface AttendanceStats {
  totalSessions: number;
  totalPresent: number;
  rate: number;
}

export interface GradeStats {
  averageScore: number;
  totalGrades: number;
}

export interface RevenueByMonth {
  month: string;
  revenue: number;
}

export interface StudentsBySubject {
  name: string;
  value: number;
}

export interface DashboardOverviewResponse {
  overview: OverviewStats;
  attendanceRate: number;
  averageScore: number;
  newStudentsThisMonth: number;
  revenueByMonth: RevenueByMonth[];
  studentsBySubject: StudentsBySubject[];
}

@Injectable()
export class AdminStatsService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(ClassEntity.name) private classModel: Model<ClassDocument>,
    @InjectModel(Attendance.name) private attendanceModel: Model<AttendanceDocument>,
    @InjectModel(Grade.name) private gradeModel: Model<GradeDocument>,
    @InjectModel(Session.name) private sessionModel: Model<SessionDocument>,
    private readonly revenueService: RevenueService,
  ) {}

  async getDashboardOverview(branchId?: string): Promise<DashboardOverviewResponse> {
    const branchFilter = branchId ? { branchId: new Types.ObjectId(branchId) } : {};

    // 1. Get student stats
    const studentStats = await this.getStudentStats(branchFilter);

    // 2. Get teacher stats
    const teacherStats = await this.getTeacherStats(branchFilter);

    // 3. Get class stats
    const classStats = await this.getClassStats(branchFilter);

    // 4. Get revenue stats
    const revenueStats = await this.getRevenueStats(branchId);

    // 5. Get attendance rate (overall)
    const attendanceRate = await this.getOverallAttendanceRate();

    // 6. Get average score
    const averageScore = await this.getAverageScore();

    // 7. Get revenue by month (last 6 months)
    const revenueByMonth = await this.getRevenueByMonth(branchId);

    // 8. Get students distribution by subject/class
    const studentsBySubject = await this.getStudentsBySubject(branchFilter);

    return {
      overview: {
        students: studentStats,
        teachers: teacherStats,
        classes: classStats,
        revenue: revenueStats,
      },
      attendanceRate,
      averageScore,
      newStudentsThisMonth: studentStats.newThisMonth,
      revenueByMonth,
      studentsBySubject,
    };
  }

  private async getStudentStats(branchFilter: any) {
    const total = await this.userModel.countDocuments({
      role: UserRole.Student,
      status: { $ne: 'inactive' },
      ...NOT_ARCHIVED,
      ...branchFilter,
    });

    // Students created this month
    // FIN-02: đầu tháng theo giờ VN
    const { year, month } = vnYearMonth(new Date());
    const startOfMonth = startOfMonthVN(year, month);

    const newThisMonth = await this.userModel.countDocuments({
      role: UserRole.Student,
      createdAt: { $gte: startOfMonth },
      ...branchFilter,
    });

    // Students created last month for trend calculation
    const startOfLastMonth = startOfMonthVN(year, month - 1);

    const lastMonthTotal = await this.userModel.countDocuments({
      role: UserRole.Student,
      createdAt: { $lt: startOfMonth },
      ...branchFilter,
    });

    const previousMonthNew = await this.userModel.countDocuments({
      role: UserRole.Student,
      createdAt: { $gte: startOfLastMonth, $lt: startOfMonth },
      ...branchFilter,
    });

    let trend = '+0%';
    if (previousMonthNew > 0) {
      const change = Math.round(((newThisMonth - previousMonthNew) / previousMonthNew) * 100);
      trend = change >= 0 ? `+${change}%` : `${change}%`;
    } else if (newThisMonth > 0) {
      trend = '+100%';
    }

    return {
      total,
      newThisMonth,
      trend: `${trend} so với tháng trước`,
    };
  }

  private async getTeacherStats(branchFilter: any) {
    const total = await this.userModel.countDocuments({
      role: UserRole.Teacher,
      ...NOT_ARCHIVED,
      ...branchFilter,
    });

    const active = await this.userModel.countDocuments({
      role: UserRole.Teacher,
      status: 'active',
      ...branchFilter,
    });

    return { total, active };
  }

  private async getClassStats(branchFilter: any) {
    const total = await this.classModel.countDocuments({
      ...branchFilter,
      ...NOT_ARCHIVED,
    });
    const active = await this.classModel.countDocuments({
      status: 'active',
      ...branchFilter,
    });

    return { total, active };
  }

  /** FIN-02: doanh thu tháng này / tháng trước theo giờ VN, qua RevenueService. */
  private async getRevenueStats(branchId?: string) {
    const { year, month } = vnYearMonth(new Date());
    const startOfMonth = startOfMonthVN(year, month);
    const [thisMonthSum, lastMonthSum] = await Promise.all([
      this.revenueService.sumRevenue(
        { from: startOfMonth, to: startOfMonthVN(year, month + 1) },
        branchId,
      ),
      this.revenueService.sumRevenue(
        { from: startOfMonthVN(year, month - 1), to: startOfMonth },
        branchId,
      ),
    ]);
    const thisMonth = thisMonthSum.total;
    const lastMonth = lastMonthSum.total;

    // Calculate trend
    let trend = '+0%';
    if (lastMonth > 0) {
      const change = Math.round(((thisMonth - lastMonth) / lastMonth) * 100);
      trend = change >= 0 ? `+${change}%` : `${change}%`;
    } else if (thisMonth > 0) {
      trend = '+100%';
    }

    return {
      thisMonth,
      lastMonth,
      trend: `${trend} so với tháng trước`,
    };
  }

  private async getOverallAttendanceRate(): Promise<number> {
    // Buổi đã nghỉ hoặc đã lưu trữ không tính, như thống kê của từng học sinh.
    const cancelled = await this.sessionModel
      .distinct('_id', { status: SessionStatus.Cancelled })
      .exec();
    const result = await this.attendanceModel.aggregate([
      { $match: { sessionId: { $nin: cancelled } } },
      {
        $group: {
          _id: null,
          totalPresent: {
            $sum: {
              $cond: [{ $eq: ['$status', 'present'] }, 1, 0],
            },
          },
          totalLate: {
            $sum: {
              $cond: [{ $eq: ['$status', 'late'] }, 1, 0],
            },
          },
          total: { $sum: 1 },
        },
      },
    ]);

    if (!result[0] || result[0].total === 0) {
      return 0;
    }

    // Count present + late as attended
    const attended = result[0].totalPresent + result[0].totalLate;
    return Math.round((attended / result[0].total) * 1000) / 10; // 1 decimal place
  }

  private async getAverageScore(): Promise<number> {
    const result = await this.gradeModel.aggregate([
      {
        $match: {
          score: { $exists: true, $ne: null },
        },
      },
      {
        $group: {
          _id: null,
          avgScore: { $avg: '$score' },
          total: { $sum: 1 },
        },
      },
    ]);

    if (!result[0] || result[0].total === 0) {
      return 0;
    }

    return Math.round(result[0].avgScore * 10) / 10; // 1 decimal place
  }

  /** FIN-02: 6 tháng gần nhất (tính cả tháng này) theo giờ VN, đơn vị triệu đồng. */
  private async getRevenueByMonth(branchId?: string): Promise<RevenueByMonth[]> {
    const { year, month } = vnYearMonth(new Date());
    const from = startOfMonthVN(year, month - 5);
    const to = startOfMonthVN(year, month + 1);
    const rows = await this.revenueService.revenueByMonth({ from, to }, branchId);
    const byKey = new Map(rows.map((r) => [r.month, r.revenue]));

    const months: RevenueByMonth[] = [];
    for (let i = 5; i >= 0; i--) {
      const { year: y, month: m } = vnYearMonth(startOfMonthVN(year, month - i));
      const revenue = byKey.get(`${y}-${String(m).padStart(2, '0')}`) ?? 0;
      months.push({
        month: `Tháng ${m}`,
        revenue: Math.round(revenue / 1000000), // triệu đồng
      });
    }
    return months;
  }

  private async getStudentsBySubject(branchFilter: any): Promise<StudentsBySubject[]> {
    // Get classes with student counts
    const classes = await this.classModel.aggregate([
      { $match: { status: 'active', ...branchFilter } },
      {
        $project: {
          subject: 1,
          studentCount: { $size: { $ifNull: ['$studentIds', []] } },
        },
      },
      {
        $group: {
          _id: '$subject',
          value: { $sum: '$studentCount' },
        },
      },
      { $sort: { value: -1 } },
    ]);

    // Map to friendly names or use original
    const subjectMap: Record<string, string> = {
      math: 'Toán',
      english: 'Anh Văn',
      physics: 'Vật Lý',
      chemistry: 'Hóa Học',
      literature: 'Văn Học',
      biology: 'Sinh Học',
      history: 'Lịch Sử',
      geography: 'Địa Lý',
    };

    const results = classes.map((c) => ({
      name: subjectMap[c._id] || c._id || 'Khác',
      value: c.value,
    }));

    // If no data, return default
    if (results.length === 0) {
      return [
        { name: 'Toán', value: 0 },
        { name: 'Anh Văn', value: 0 },
        { name: 'Khác', value: 0 },
      ];
    }

    // Limit to top 4, group rest as "Khác"
    if (results.length > 4) {
      const top3 = results.slice(0, 3);
      const others = results.slice(3).reduce((sum, r) => sum + r.value, 0);
      return [...top3, { name: 'Khác', value: others }];
    }

    return results;
  }
}
