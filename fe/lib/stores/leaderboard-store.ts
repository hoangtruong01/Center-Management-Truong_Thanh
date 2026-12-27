import { create } from "zustand";
import api from "@/lib/api";
import { logError } from "@/lib/log";

/**
 * Dòng bảng xếp hạng. Học sinh/phụ huynh chỉ nhận rank, studentName, điểm (hoặc tỉ lệ
 * chuyên cần) và isMe, tối đa 20 dòng. Admin/giáo viên nhận thêm các trường còn lại.
 */
export interface ScoreLeaderboardItem {
  rank: number;
  studentName: string;
  averageScore: number;
  /** Chỉ HS/PH: dòng của chính mình (hoặc của con). */
  isMe?: boolean;
  /** Các trường dưới chỉ có khi admin/giáo viên xem. */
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
  /** Chỉ HS/PH: dòng của chính mình (hoặc của con). */
  isMe?: boolean;
  /** Các trường dưới chỉ có khi admin/giáo viên xem. */
  studentId?: string;
  studentCode?: string;
  avatarUrl?: string;
  presentCount?: number;
  totalSessions?: number;
  daysEnrolled?: number;
}

/** Câu báo lỗi tiếng Việt theo mã HTTP của API xếp hạng. */
export function leaderboardErrorMessage(error: unknown): string {
  const res = (error as { response?: { status?: number; data?: { message?: unknown } } })
    ?.response;
  if (res?.status === 403) {
    return "Bạn chỉ xem được bảng xếp hạng của cơ sở mình";
  }
  if (res?.status === 404) {
    return "Không tìm thấy lớp, hoặc bạn không có quyền xem bảng xếp hạng của lớp này";
  }
  const message = res?.data?.message;
  return typeof message === "string" && message
    ? message
    : "Không tải được bảng xếp hạng. Vui lòng thử lại";
}

export interface LeaderboardSummary {
  totalStudents: number;
  averageScore: number;
  averageAttendanceRate: number;
}

export interface LeaderboardResponse {
  score: ScoreLeaderboardItem[];
  attendance: AttendanceLeaderboardItem[];
  summary: LeaderboardSummary;
}

export interface MyRankResponse {
  scoreRank: number | null;
  attendanceRank: number | null;
  /** Số HS có mặt ở từng bảng; chưa có dữ liệu thì không vào bảng đó. */
  scoreStudents?: number;
  attendanceStudents?: number;
}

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
      set({ leaderboard: res.data, loading: false });
    } catch (error) {
      // Không giữ bảng cũ (có thể là của cơ sở/lớp khác)
      set({ leaderboard: null, error: leaderboardErrorMessage(error), loading: false });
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
      set({ leaderboard: res.data, loading: false });
    } catch (error) {
      set({ leaderboard: null, error: leaderboardErrorMessage(error), loading: false });
    }
  },

  fetchMyRank: async () => {
    try {
      const res = await api.get("/grades/leaderboard/my-rank");
      set({ myRank: res.data });
    } catch (error: any) {
      logError("Failed to fetch my rank:", error);
    }
  },

  clearError: () => set({ error: null }),
  
  reset: () => set({ 
    leaderboard: null, 
    myRank: null, 
    loading: false, 
    error: null 
  }),
}));
