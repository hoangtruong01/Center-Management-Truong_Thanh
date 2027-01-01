"use client";

import LeaderboardCard, { LEADERBOARD_LABEL } from "@/components/leaderboard/leaderboard-card";
import { useLeaderboardStore } from "@/lib/stores/leaderboard-store";

/** Bảng xếp hạng của học sinh. Dữ liệu do màn chính tải sẵn vào store. */
export default function LeaderboardPanel() {
  const { leaderboard, myRank, loading, error } = useLeaderboardStore();

  return (
    <LeaderboardCard
      leaderboard={leaderboard}
      loading={loading}
      error={error}
      footer={(view) => {
        const rank = view === "score" ? myRank?.scoreRank : myRank?.attendanceRank;
        const students = view === "score" ? myRank?.scoreStudents : myRank?.attendanceStudents;
        return (
          <>
            Vị trí hiện tại của bạn:{" "}
            <b className="text-gray-900">{rank ? `Hạng ${rank}` : "Chưa có xếp hạng"}</b> trong{" "}
            {LEADERBOARD_LABEL[view]}
            {!!students && ` (${students} học sinh)`}
          </>
        );
      }}
    />
  );
}
