import { create } from "zustand";
import { api } from "@/lib/api";
import { friendlyError } from "@/lib/errors";

/**
 * Rows differ by viewer (BE grades e4e08f0):
 * - student/parent: only { rank, studentName, averageScore | attendanceRate, isMe },
 *   at most 20 rows.
 * - teacher/admin: full rows (studentId, totals…), no isMe.
 */
export interface ScoreLeaderboardItem {
  rank: number;
  studentName: string;
  averageScore: number;
  isMe?: boolean;
  studentId?: string;
  studentCode?: string;
  avatarUrl?: string;
  totalGrades?: number;
  className?: string;
}

export interface AttendanceLeaderboardItem {
  rank: number;
  studentName: string;
  attendanceRate: number;
  isMe?: boolean;
  studentId?: string;
  studentCode?: string;
  avatarUrl?: string;
  presentCount?: number;
  totalSessions?: number;
  daysEnrolled?: number;
}

/** Row belongs to the viewer (student) or one of their children (parent). */
export const isOwnRow = (
  item: { isMe?: boolean; studentId?: string },
  userId?: string,
) => item.isMe === true || (!!userId && !!item.studentId && item.studentId === userId);

/** Stable key without studentId (no longer sent to students/parents). */
export const leaderboardRowKey = (
  item: { rank: number; studentName?: string; studentId?: string },
  index: number,
) => item.studentId || `${item.rank}-${item.studentName ?? ""}-${index}`;

/** Has at least one test. Public rows carry no totalGrades: fall back to the average. */
const hasScore = (r: { totalGrades?: number; averageScore?: number }) =>
  typeof r.totalGrades === "number" ? r.totalGrades > 0 : (r.averageScore ?? 0) > 0;

/**
 * Students without any test are sent as "0.0" rows: leave them out, so nobody
 * gets a medal (or a public zero) for having no score yet.
 */
export function withoutUnscored(board: LeaderboardResponse): LeaderboardResponse {
  const rows = Array.isArray(board?.score) ? board.score : [];
  // LRN-10 server: already filtered, and a real average of 0 keeps its rank
  if (typeof board?.summary?.scoreStudents === "number") return { ...board, score: rows };
  return {
    ...board,
    score: rows.filter(hasScore),
    ownUnscored: rows.some((r) => r.isMe === true && !hasScore(r)),
  };
}

const leaderboardErrorMessage = (error: any) => {
  const status = error?.response?.status;
  if (status === 403) return "Bạn chỉ xem được bảng xếp hạng của cơ sở mình.";
  if (status === 404) return "Không tìm thấy lớp, hoặc bạn không thuộc lớp này.";
  return friendlyError(error, "Không tải được bảng xếp hạng. Vui lòng thử lại.");
};

export interface LeaderboardSummary {
  totalStudents: number;
  averageScore: number;
  averageAttendanceRate: number;
  /** Size of each board (LRN-10 server only). */
  scoreStudents?: number;
  attendanceStudents?: number;
}

export interface LeaderboardResponse {
  score: ScoreLeaderboardItem[];
  attendance: AttendanceLeaderboardItem[];
  summary: LeaderboardSummary;
  /** Set by the app: the viewer has no test yet, so no score rank to show. */
  ownUnscored?: boolean;
}

export interface MyRankResponse {
  scoreRank: number | null;
  attendanceRank: number | null;
  totalStudents: number;
  scoreStudents?: number;
  attendanceStudents?: number;
}

/** Number of students the rank is counted against, for the given board. */
export const rankTotal = (r: MyRankResponse | null, board: "score" | "attendance") =>
  (board === "score" ? r?.scoreStudents : r?.attendanceStudents) ?? r?.totalStudents;

interface LeaderboardState {
  // Data
  leaderboard: LeaderboardResponse | null;
  myRank: MyRankResponse | null;

  // Loading & Error states
  loading: boolean;
  error: string | null;

  // Actions
  fetchLeaderboard: (params?: {
    branchId?: string;
    classId?: string;
    limit?: number;
  }) => Promise<void>;

  fetchTeacherLeaderboard: (params?: {
    classId?: string;
    limit?: number;
  }) => Promise<void>;

  fetchMyRank: () => Promise<void>;

  clearError: () => void;
  reset: () => void;
}

export const useLeaderboardStore = create<LeaderboardState>((set) => ({
  leaderboard: null,
  myRank: null,
  loading: false,
  error: null,

  fetchLeaderboard: async (params) => {
    set({ loading: true, error: null });
    try {
      const queryParams = new URLSearchParams();
      if (params?.branchId) queryParams.append("branchId", params.branchId);
      if (params?.classId) queryParams.append("classId", params.classId);
      if (params?.limit) queryParams.append("limit", params.limit.toString());

      const query = queryParams.toString();
      const url = `/grades/leaderboard${query ? `?${query}` : ""}`;

      const res = await api.get(url);
      set({ leaderboard: withoutUnscored(res.data), loading: false });
    } catch (error: any) {
      set({ error: leaderboardErrorMessage(error), loading: false });
    }
  },

  fetchTeacherLeaderboard: async (params) => {
    set({ loading: true, error: null });
    try {
      const queryParams = new URLSearchParams();
      if (params?.classId) queryParams.append("classId", params.classId);
      if (params?.limit) queryParams.append("limit", params.limit.toString());

      const query = queryParams.toString();
      const url = `/grades/leaderboard/teacher${query ? `?${query}` : ""}`;

      const res = await api.get(url);
      set({ leaderboard: withoutUnscored(res.data), loading: false });
    } catch (error: any) {
      set({ error: leaderboardErrorMessage(error), loading: false });
    }
  },

  fetchMyRank: async () => {
    try {
      const res = await api.get("/grades/leaderboard/my-rank");
      set({ myRank: res.data });
    } catch (error: any) {
      // Footer is optional: hide it rather than show an old rank.
      set({ myRank: null });
      console.warn("[leaderboard] my-rank failed", error?.message);
    }
  },

  clearError: () => set({ error: null }),

  reset: () =>
    set({
      leaderboard: null,
      myRank: null,
      loading: false,
      error: null,
    }),
}));
