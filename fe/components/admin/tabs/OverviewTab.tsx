"use client";
import AdminOverview from "@/components/overview/admin-overview";
import { Card } from "@/components/ui/card";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { subjectChartColor } from "@/lib/constants/subjects";
import { useReducedMotion } from "@/lib/motion";
import type { DashboardOverviewResponse } from "@/lib/stores/admin-stats-store";
import type { Class } from "@/lib/stores/classes-store";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { formatAttendanceRate } from "@/lib/attendance-rate";
import { decimal } from "@/lib/decimal";

interface OverviewTabProps {
  statsLoading: boolean;
  dashboardData: DashboardOverviewResponse | null;
  classes: Class[];
}

export default function OverviewTab({
  statsLoading,
  dashboardData,
  classes,
}: OverviewTabProps) {
  return (
    <div className="space-y-6">
      <AdminOverview stats={dashboardData?.overview ?? null} classes={classes} />
      {statsLoading && !dashboardData ? (
        <ChartsLoading />
      ) : (
        <OverviewCharts dashboardData={dashboardData} />
      )}
    </div>
  );
}

/** Khung xám cùng chỗ với biểu đồ, để trang không nhảy khi số liệu về. */
function ChartsLoading() {
  return (
    <SkeletonRegion label="Đang tải dữ liệu..." className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {[0, 1].map((card) => (
          <Card key={card} className="p-6">
            <Skeleton className="mb-2 h-5 w-2/5" />
            <Skeleton className="mb-4 h-4 w-3/5" />
            <Skeleton className="h-72 rounded-xl" />
          </Card>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {[0, 1, 2].map((card) => (
          <Card key={card} className="p-5">
            <Skeleton className="mb-2 h-4 w-1/2" />
            <Skeleton className="h-8 w-1/3" />
          </Card>
        ))}
      </div>
    </SkeletonRegion>
  );
}

function OverviewCharts({ dashboardData }: Pick<OverviewTabProps, "dashboardData">) {
  const animated = !useReducedMotion();
  return (
    <div className="space-y-6">
      {/* Charts Section */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <div className="flex items-center gap-3 mb-4">
            <span className="text-2xl">📈</span>
            <div>
              <p className="font-bold text-gray-900">Doanh thu theo tháng</p>
              <p className="text-xs text-gray-500">
                Biểu đồ doanh thu 6 tháng gần nhất (triệu đồng)
              </p>
            </div>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dashboardData?.revenueByMonth || []}>
                <defs>
                  <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-blue-600)" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="var(--color-blue-600)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-gray-200)" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: "var(--color-gray-600)" }} />
                <YAxis tick={{ fontSize: 11, fill: "var(--color-gray-600)" }} tickFormatter={decimal} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "white",
                    border: "none",
                    borderRadius: "12px",
                    boxShadow: "0 10px 40px rgba(0,0,0,0.1)",
                  }}
                  formatter={(value: number) => [`${decimal(value)} triệu`, "Doanh thu"]}
                />
                <Area
                  isAnimationActive={animated}
                  type="monotone"
                  dataKey="revenue"
                  stroke="var(--color-blue-600)"
                  strokeWidth={3}
                  fill="url(#colorRevenue)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-6">
          <div className="flex items-center gap-3 mb-4">
            <span className="text-2xl">🎯</span>
            <div>
              <p className="font-bold text-gray-900">Phân bổ học sinh</p>
              <p className="text-xs text-gray-500">Theo môn học</p>
            </div>
          </div>
          <div className="h-72">
            <div
              className="h-full"
              role="img"
              aria-label={(dashboardData?.studentsBySubject || [])
                .map((item) => `${item.name}: ${item.value} học sinh`)
                .join(", ")}
            >
              <div className="h-full" aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart accessibilityLayer={false}>
                    <Pie
                      isAnimationActive={animated}
                      rootTabIndex={-1}
                      data={dashboardData?.studentsBySubject || []}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={100}
                      innerRadius={60}
                      label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                    >
                      {(dashboardData?.studentsBySubject || []).map((item, idx) => (
                        <Cell key={idx} fill={subjectChartColor(item.name, idx)} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Quick Stats */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border border-emerald-200 p-5 bg-linear-to-br from-emerald-50 to-green-50">
          <div className="flex items-center gap-3">
            <span className="text-3xl">✅</span>
            <div>
              <p className="text-sm text-gray-600">Tỷ lệ đi học</p>
              <p className="text-2xl font-bold text-emerald-700">
                {/* API trả 0 cả khi chưa có buổi nào được điểm danh */}
                {formatAttendanceRate(dashboardData?.attendanceRate || null)}
              </p>
            </div>
          </div>
        </Card>
        <Card className="border border-blue-200 p-5 bg-linear-to-br from-blue-50 to-indigo-50">
          <div className="flex items-center gap-3">
            <span className="text-3xl">📊</span>
            <div>
              <p className="text-sm text-gray-600">Điểm TB toàn trường</p>
              <p className="text-2xl font-bold text-blue-700">
                {decimal(dashboardData?.averageScore || 0)}
              </p>
            </div>
          </div>
        </Card>
        <Card className="border border-amber-200 p-5 bg-linear-to-br from-amber-50 to-orange-50">
          <div className="flex items-center gap-3">
            <span className="text-3xl">🎓</span>
            <div>
              <p className="text-sm text-gray-600">Học sinh mới tháng này</p>
              <p className="text-2xl font-bold text-amber-700">
                +{dashboardData?.newStudentsThisMonth || 0}
              </p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
