"use client";

import { useState, type ReactNode } from "react";
import { Trophy, Users, type LucideIcon } from "lucide-react";
import { OverviewLoading, OverviewNote } from "@/components/overview/overview-ui";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { RankBadge } from "@/components/ui/rank-badge";
import { formatAttendanceRate } from "@/lib/attendance-rate";
import { decimal } from "@/lib/decimal";
import type {
  AttendanceLeaderboardItem,
  LeaderboardResponse,
  ScoreLeaderboardItem,
} from "@/lib/stores/leaderboard-store";
import { cn } from "@/lib/utils";

export type LeaderboardView = "score" | "attendance";

const ICON: Record<LeaderboardView, LucideIcon> = { score: Trophy, attendance: Users };

/** Tên mặc định của hai bảng; màn quản trị gọi bảng điểm là "Điểm số". */
export const LEADERBOARD_LABEL: Record<LeaderboardView, string> = {
  score: "Top điểm",
  attendance: "Chuyên cần",
};

interface LeaderboardCardProps {
  leaderboard: LeaderboardResponse | null;
  loading: boolean;
  error?: string | null;
  labels?: Record<LeaderboardView, string>;
  /** Có thì nơi gọi giữ bảng đang xem, rời màn rồi quay lại vẫn như cũ. */
  view?: LeaderboardView;
  onView?: (view: LeaderboardView) => void;
  /** Phía trên hai nút chọn bảng, vd. bộ lọc cơ sở. */
  toolbar?: ReactNode;
  /** Dòng cuối thẻ theo bảng đang xem. */
  footer?: (view: LeaderboardView) => ReactNode;
}

/**
 * Bảng xếp hạng dùng chung. Server chỉ trả lớp, số bài, số buổi cho quản trị và giáo viên,
 * nên học sinh tự nhiên không thấy các phần đó.
 */
export default function LeaderboardCard({
  leaderboard,
  loading,
  error,
  labels = LEADERBOARD_LABEL,
  view: shownView,
  onView,
  toolbar,
  footer,
}: LeaderboardCardProps) {
  const [ownView, setOwnView] = useState<LeaderboardView>("score");
  const view = shownView ?? ownView;
  const rows =
    view === "score" ? leaderboard?.score.map(scoreRow) : leaderboard?.attendance.map(attendanceRow);

  return (
    <Card className="overflow-hidden">
      <div className="space-y-3 p-4">
        {toolbar}
        <div role="group" aria-label="Xếp hạng theo" className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1">
          {(["score", "attendance"] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => (onView ?? setOwnView)(key)}
              className={cn(
                "flex min-h-10 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                view === key ? "bg-white text-blue-700 shadow-sm" : "text-gray-700 hover:bg-white",
              )}
            >
              <Icon icon={ICON[key]} />
              {labels[key]}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <OverviewLoading>Đang tải bảng xếp hạng...</OverviewLoading>
      ) : error ? (
        <p role="alert" className="border-t border-gray-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      ) : !rows?.length ? (
        <OverviewNote>Chưa có dữ liệu xếp hạng</OverviewNote>
      ) : (
        <ol>
          {rows.map((row, index) => (
            <li
              key={`${view}-${index}`}
              className={cn(
                "flex items-center gap-3 border-t border-gray-200 px-4 py-2.5",
                row.isMe && "bg-blue-50",
              )}
            >
              <RankBadge rank={row.rank} />
              <div className="min-w-0 flex-1">
                <p className="wrap-break-word font-bold text-gray-900">
                  {row.name}
                  {row.isMe && <span className="ml-2 text-[13px] font-semibold text-blue-700">(Bạn)</span>}
                </p>
                {row.detail && <p className="wrap-break-word text-[13px] text-gray-600">{row.detail}</p>}
              </div>
              <p className="shrink-0 text-right">
                <span className="block text-lg font-extrabold leading-tight tabular-nums text-gray-900">
                  {row.value}
                </span>
                <span className="text-xs text-gray-600">{row.unit}</span>
              </p>
            </li>
          ))}
        </ol>
      )}

      {footer && (
        <div className="border-t border-gray-200 px-4 py-3 text-center text-sm text-gray-700">{footer(view)}</div>
      )}
    </Card>
  );
}

const scoreRow = (row: ScoreLeaderboardItem) => ({
  rank: row.rank,
  name: row.studentName,
  isMe: row.isMe,
  detail: row.className || (row.totalGrades !== undefined && `${row.totalGrades} bài kiểm tra`),
  value: decimal(row.averageScore),
  unit: "Điểm TB",
});

const attendanceRow = (row: AttendanceLeaderboardItem) => ({
  rank: row.rank,
  name: row.studentName,
  isMe: row.isMe,
  detail: row.daysEnrolled !== undefined && `Đã theo học ${row.daysEnrolled} ngày`,
  value: formatAttendanceRate(row.attendanceRate),
  unit: row.totalSessions !== undefined ? `${row.presentCount ?? 0}/${row.totalSessions} buổi` : "Chuyên cần",
});
