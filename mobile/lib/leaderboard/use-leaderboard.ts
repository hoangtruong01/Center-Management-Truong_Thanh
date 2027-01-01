import { useCallback, useEffect, useState } from "react";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useLeaderboardStore } from "@/lib/stores/leaderboard-store";
import type { Board } from "./rows";

const LIMIT = 20;

/**
 * Data of the leaderboard for the signed-in role. `branchId`: the one chosen on
 * the admin screen ("" = all); left out, an admin sees their own branch.
 */
export function useLeaderboard(branchId?: string) {
  const user = useAuthStore((s) => s.user);
  const { leaderboard, myRank, loading, error, fetchLeaderboard, fetchTeacherLeaderboard, fetchMyRank } =
    useLeaderboardStore();
  const [board, setBoard] = useState<Board>("score");
  const [refreshing, setRefreshing] = useState(false);
  const role = user?.role;
  // The server keeps everyone else to their own branch (another one → 403)
  const branch = role === "admin" ? (branchId ?? user?.branchId) : undefined;

  const load = useCallback(async () => {
    // Opened by a link: the signed-in user is not read from the phone yet
    if (!role) return;
    if (role === "teacher") await fetchTeacherLeaderboard({ limit: LIMIT });
    else await fetchLeaderboard({ limit: LIMIT, ...(branch && { branchId: branch }) });
    if (role === "student") await fetchMyRank();
  }, [role, branch, fetchLeaderboard, fetchTeacherLeaderboard, fetchMyRank]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  return { user, leaderboard, myRank, loading, error, board, setBoard, refreshing, onRefresh };
}
