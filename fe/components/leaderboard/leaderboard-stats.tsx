import { StatStrip } from "@/components/overview/overview-ui";
import { formatAttendanceRate } from "@/lib/attendance-rate";
import { decimal } from "@/lib/decimal";
import type { LeaderboardResponse } from "@/lib/stores/leaderboard-store";

/** Ba số chung của bảng xếp hạng, cho giáo viên và quản trị. */
export default function LeaderboardStats({ leaderboard }: { leaderboard: LeaderboardResponse | null }) {
  const summary = leaderboard?.summary;
  return (
    <StatStrip
      stats={[
        { label: "Tổng học sinh", value: summary?.totalStudents ?? 0 },
        { label: "Điểm TB", value: decimal(summary?.averageScore ?? 0) },
        { label: "Tỷ lệ chuyên cần", value: formatAttendanceRate(summary?.averageAttendanceRate || null) },
      ]}
    />
  );
}
