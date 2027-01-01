"use client";
import { BranchFilter } from "@/components/admin/filters";
import LeaderboardCard, { LEADERBOARD_LABEL, type LeaderboardView } from "@/components/leaderboard/leaderboard-card";
import LeaderboardStats from "@/components/leaderboard/leaderboard-stats";
import type { LeaderboardResponse } from "@/lib/stores/leaderboard-store";

interface LeaderboardTabProps {
  branches: Array<{ _id: string; name: string }>;
  branchId: string;
  setBranchId: (id: string) => void;
  view: LeaderboardView;
  setView: (view: LeaderboardView) => void;
  leaderboard: LeaderboardResponse | null;
  loading: boolean;
  error: string | null;
}

const LABELS = { ...LEADERBOARD_LABEL, score: "Điểm số" };

export default function LeaderboardTab({
  branches,
  branchId,
  setBranchId,
  view,
  setView,
  leaderboard,
  loading,
  error,
}: LeaderboardTabProps) {
  return (
    <div className="space-y-4">
      <LeaderboardCard
        leaderboard={leaderboard}
        loading={loading}
        error={error}
        labels={LABELS}
        view={view}
        onView={setView}
        toolbar={
          <div className="flex justify-end">
            <BranchFilter branches={branches} value={branchId} onChange={setBranchId} />
          </div>
        }
      />
      <LeaderboardStats leaderboard={leaderboard} />
    </div>
  );
}
