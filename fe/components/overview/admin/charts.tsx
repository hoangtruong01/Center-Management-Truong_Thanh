"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { LoadFailed, OverviewCard, StatStrip } from "@/components/overview/overview-ui";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import SubjectDonut from "@/components/ui/subject-donut";
import { formatAttendanceRate } from "@/lib/attendance-rate";
import { decimal } from "@/lib/decimal";
import { useReducedMotion } from "@/lib/motion";
import type { DashboardOverviewResponse } from "@/lib/stores/admin-stats-store";

const TICK = { fontSize: 12, fill: "var(--color-gray-600)" };
const students = (count: number) => `${count} học sinh`;

/** Phần dưới Tổng quan quản trị: doanh thu, học sinh theo môn và các số chung. */
export default function AdminCharts({
  data,
  failed,
  onRetry,
}: {
  /** null khi đang tải hoặc tải lỗi. */
  data: DashboardOverviewResponse | null;
  failed: boolean;
  onRetry: () => void;
}) {
  const isAnimated = !useReducedMotion();

  if (!data) {
    if (!failed) return <ChartsLoading />;
    return (
      <OverviewCard title="Số liệu trung tâm">
        <LoadFailed onRetry={onRetry}>Chưa tải được số liệu của trung tâm.</LoadFailed>
      </OverviewCard>
    );
  }
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        <OverviewCard title="Doanh thu theo tháng">
          <div className="px-4 pb-4">
            <p className="mb-3 text-[13px] text-gray-600">6 tháng gần nhất, triệu đồng</p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.revenueByMonth} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                  <CartesianGrid vertical={false} stroke="var(--color-gray-200)" />
                  <XAxis dataKey="month" tick={TICK} tickLine={false} />
                  <YAxis tick={TICK} tickFormatter={decimal} tickLine={false} axisLine={false} />
                  <Tooltip formatter={(value: number) => [`${decimal(value)} triệu`, "Doanh thu"]} />
                  <Area
                    isAnimationActive={isAnimated}
                    type="monotone"
                    dataKey="revenue"
                    stroke="var(--color-blue-600)"
                    strokeWidth={2}
                    fill="var(--color-blue-600)"
                    fillOpacity={0.1}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </OverviewCard>
        <OverviewCard title="Phân bổ học sinh">
          <div className="px-4 pb-4">
            <p className="mb-3 text-[13px] text-gray-600">Theo môn học</p>
            <SubjectDonut items={data.studentsBySubject} format={students} />
          </div>
        </OverviewCard>
      </div>
      <StatStrip
        stats={[
          // API trả 0 cả khi chưa có buổi nào được điểm danh hay chưa có điểm
          { label: "Tỷ lệ đi học", value: formatAttendanceRate(data.attendanceRate || null) },
          { label: "Điểm TB toàn trường", value: data.averageScore ? decimal(data.averageScore) : "—" },
          { label: "Học sinh mới tháng này", value: data.newStudentsThisMonth },
        ]}
      />
    </>
  );
}

/** Khung xám cùng chỗ với biểu đồ, để trang không nhảy khi số liệu về. */
function ChartsLoading() {
  return (
    <SkeletonRegion label="Đang tải số liệu của trung tâm..." className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1].map((card) => (
          <div key={card} className="rounded-[20px] bg-white p-4">
            <Skeleton className="mb-3 h-5 w-2/5" />
            <Skeleton className="h-64 rounded-xl" />
          </div>
        ))}
      </div>
      <Skeleton className="h-19 rounded-[20px]" />
    </SkeletonRegion>
  );
}
