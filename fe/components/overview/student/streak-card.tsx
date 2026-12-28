import { Flame } from "lucide-react";
import { LoadFailed, OverviewCard, OverviewLoading } from "@/components/overview/overview-ui";
import { IconTile } from "@/components/ui/icon";
import { streakAdvice, type AttendanceStreak } from "@/lib/overview/badges";
import type { Loaded } from "@/lib/overview/use-load";

export default function StreakCard({ streak }: { streak: Loaded<AttendanceStreak> }) {
  return (
    <OverviewCard title="Chuỗi điểm danh">
      {streak.failed ? (
        <LoadFailed onRetry={streak.retry}>Chưa tải được chuỗi điểm danh.</LoadFailed>
      ) : !streak.data ? (
        <OverviewLoading>Đang tải chuỗi điểm danh...</OverviewLoading>
      ) : (
        <Streak streak={streak.data} />
      )}
    </OverviewCard>
  );
}

function Streak({ streak }: { streak: AttendanceStreak }) {
  const { currentStreak, bestStreak, totalPresent, totalSessions } = streak;
  return (
    <div className="px-4 pb-4 pt-1.5">
      <div className="flex items-center gap-3">
        <IconTile icon={Flame} tone="amber" />
        <div className="min-w-0">
          <p className="text-2xl font-extrabold leading-tight tabular-nums text-gray-900">
            {currentStreak} buổi
          </p>
          <p className="text-[13px] text-gray-600">
            Kỷ lục: {bestStreak} buổi, tổng có mặt: {totalPresent}/{totalSessions} buổi
          </p>
        </div>
      </div>
      <ProgressBar percent={bestStreak > 0 ? Math.min((currentStreak / bestStreak) * 100, 100) : 0} />
      <p className="mt-2.5 text-[13px] text-gray-700">{streakAdvice(streak)}</p>
    </div>
  );
}

/** Chỉ để nhìn: con số đã ghi bằng chữ ở bên cạnh. */
export function ProgressBar({ percent }: { percent: number }) {
  return (
    <div aria-hidden className="mt-3 h-2 overflow-hidden rounded-full bg-gray-200">
      <div className="h-full rounded-full bg-green-600" style={{ width: `${percent}%` }} />
    </div>
  );
}
