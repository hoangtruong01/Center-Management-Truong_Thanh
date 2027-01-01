"use client";

import { useState } from "react";
import { Trophy, Users, type LucideIcon } from "lucide-react";
import { OverviewLoading, OverviewNote } from "@/components/overview/overview-ui";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { RankBadge } from "@/components/ui/rank-badge";
import { formatAttendanceRate } from "@/lib/attendance-rate";
import { decimal } from "@/lib/decimal";
import { useLeaderboardStore } from "@/lib/stores/leaderboard-store";
import { cn } from "@/lib/utils";

type View = "score" | "attendance";

const VIEWS: { key: View; label: string; unit: string; icon: LucideIcon }[] = [
  { key: "score", label: "Top điểm", unit: "Điểm TB", icon: Trophy },
  { key: "attendance", label: "Chuyên cần", unit: "Chuyên cần", icon: Users },
];

/** Bảng xếp hạng của học sinh. Dữ liệu do màn chính tải sẵn vào store. */
export default function LeaderboardPanel() {
  const { leaderboard, myRank, loading, error } = useLeaderboardStore();
  const [view, setView] = useState<View>("score");
  const { label, unit } = VIEWS.find(({ key }) => key === view)!;
  const isScore = view === "score";
  const rows = isScore
    ? leaderboard?.score.map((row) => ({ ...row, value: decimal(row.averageScore) }))
    : leaderboard?.attendance.map((row) => ({ ...row, value: formatAttendanceRate(row.attendanceRate) }));
  const rank = isScore ? myRank?.scoreRank : myRank?.attendanceRank;
  const students = isScore ? myRank?.scoreStudents : myRank?.attendanceStudents;

  return (
    <Card className="overflow-hidden">
      <div className="p-4">
        <div role="group" aria-label="Xếp hạng theo" className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1">
          {VIEWS.map(({ key, label: text, icon }) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => setView(key)}
              className={cn(
                "flex min-h-10 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                view === key ? "bg-white text-blue-700 shadow-sm" : "text-gray-700 hover:bg-white",
              )}
            >
              <Icon icon={icon} />
              {text}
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
              <p className="min-w-0 flex-1 wrap-break-word font-bold text-gray-900">
                {row.studentName}
                {row.isMe && <span className="ml-2 text-[13px] font-semibold text-blue-700">(Bạn)</span>}
              </p>
              <p className="shrink-0 text-right">
                <span className="block text-lg font-extrabold leading-tight tabular-nums text-gray-900">{row.value}</span>
                <span className="text-xs text-gray-600">{unit}</span>
              </p>
            </li>
          ))}
        </ol>
      )}

      <p className="border-t border-gray-200 px-4 py-3 text-center text-sm text-gray-700">
        Vị trí hiện tại của bạn: <b className="text-gray-900">{rank ? `Hạng ${rank}` : "Chưa có xếp hạng"}</b> trong{" "}
        {label}
        {!!students && ` (${students} học sinh)`}
      </p>
    </Card>
  );
}
