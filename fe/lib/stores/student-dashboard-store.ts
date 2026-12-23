import { create } from "zustand";
import api from "@/lib/api";
import { EMPTY_ATTENDANCE_STATS, normalizeAttendanceStats, type AttendanceStats } from "@/lib/attendance-rate";

export interface Session {
  _id: string;
  id?: string;
  classId: string;
  date: string;
  startTime: string;
  endTime: string;
  topic?: string;
  /** Trạng thái buổi học ở BE: pending = GV tạo, chờ admin duyệt. */
  status: "pending" | "approved" | "cancelled";
  createdAt?: string;
  // Populated
  class?: {
    _id: string;
    name: string;
    teacher?: {
      _id: string;
      name: string;
    };
  };
}

export interface StudentDashboardData {
  classes: Array<{
    _id: string;
    name: string;
    description?: string;
    teacherName: string;
    schedule: Array<{
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      room?: string;
    }>;
    studentCount: number;
    progress?: number;
  }>;
  upcomingSessions: Session[];
  recentGrades: Array<{
    _id: string;
    title: string;
    className: string;
    score: number;
    maxScore: number;
    percentage: number;
    assessedAt: string;
  }>;
  attendanceStats: AttendanceStats;
  tuitionStatus: Array<{
    _id: string;
    className: string;
    amount: number;
    period: string;
    dueDate: string;
    status: "pending" | "paid" | "overdue";
  }>;
}

interface StudentDashboardState {
  data: StudentDashboardData | null;
  isLoading: boolean;
  error: string | null;
}

interface StudentDashboardActions {
  fetchDashboardData: (studentId: string) => Promise<void>;
  clearError: () => void;
}

export const useStudentDashboardStore = create<
  StudentDashboardState & StudentDashboardActions
>((set) => ({
  data: null,
  isLoading: false,
  error: null,

  fetchDashboardData: async (studentId: string) => {
    set({ isLoading: true, error: null });

    try {
      // Fetch multiple endpoints in parallel
      const [
        classesRes,
        sessionsRes,
        assessmentsRes,
        attendanceRes,
        tuitionRes,
      ] = await Promise.allSettled([
        api.get("/classes", { params: { studentId } }),
        // BE trả mọi buổi của các lớp HS đang học (404 nếu không có quyền); lọc ở dưới
        api.get("/sessions", { params: { studentId } }),
        api.get("/assessments", { params: { studentId, limit: 10 } }),
        api.get("/attendance/statistics", { params: { studentId } }),
        api.get("/tuition", { params: { studentId, status: "pending" } }),
      ]);

      // Process classes
      const classes =
        classesRes.status === "fulfilled"
          ? Array.isArray(classesRes.value.data)
            ? classesRes.value.data
            : classesRes.value.data.classes || []
          : [];

      // Process sessions: chỉ buổi đã duyệt, chưa kết thúc, gần nhất trước.
      // Buổi "pending" (GV tạo, chờ admin duyệt) chưa chắc diễn ra nên không hiện cho HS.
      if (sessionsRes.status === "rejected") {
        console.warn("Không tải được buổi học của học sinh:", sessionsRes.reason);
      }
      const sessionsRaw: Session[] =
        sessionsRes.status === "fulfilled"
          ? Array.isArray(sessionsRes.value.data)
            ? sessionsRes.value.data
            : sessionsRes.value.data.sessions || []
          : [];
      const nowMs = Date.now();
      const upcomingSessions = sessionsRaw
        .filter(
          (s) =>
            s.status === "approved" &&
            new Date(s.endTime).getTime() >= nowMs,
        )
        .sort(
          (a, b) =>
            new Date(a.startTime).getTime() - new Date(b.startTime).getTime(),
        )
        .slice(0, 10);

      // Process assessments
      const assessmentsRaw =
        assessmentsRes.status === "fulfilled"
          ? Array.isArray(assessmentsRes.value.data)
            ? assessmentsRes.value.data
            : assessmentsRes.value.data.assessments || []
          : [];

      const recentGrades = assessmentsRaw.map((a: any) => ({
        _id: a._id,
        title: a.title,
        className: a.class?.name || "N/A",
        score: a.score,
        maxScore: a.maxScore,
        percentage: (a.score / a.maxScore) * 100,
        assessedAt: a.assessedAt,
      }));

      // Process attendance stats: lỗi tải hoặc chưa có buổi => rate null (UI hiện "—", không hiện 0%)
      const attendanceStats =
        attendanceRes.status === "fulfilled"
          ? normalizeAttendanceStats(attendanceRes.value.data)
          : EMPTY_ATTENDANCE_STATS;

      // Process tuition
      const tuitionRaw =
        tuitionRes.status === "fulfilled"
          ? Array.isArray(tuitionRes.value.data)
            ? tuitionRes.value.data
            : tuitionRes.value.data.tuition || []
          : [];

      const tuitionStatus = tuitionRaw.map((t: any) => ({
        _id: t._id,
        className: t.class?.name || "N/A",
        amount: t.amount,
        period: t.period,
        dueDate: t.dueDate,
        status: t.status,
      }));

      set({
        data: {
          classes: classes.map((c: any) => ({
            _id: c._id,
            name: c.name,
            description: c.description,
            teacherName: c.teacherId?.name || c.teacher?.name || "Chưa có GV",
            schedule: c.schedule || [],
            studentCount: c.studentIds?.length || 0,
            status: c.status || "active",
            progress: 75, // TODO: Calculate from sessions
          })),
          upcomingSessions,
          recentGrades,
          attendanceStats,
          tuitionStatus,
        },
        isLoading: false,
      });
    } catch (error: any) {
      const message =
        error.response?.data?.message || "Lỗi khi tải dữ liệu dashboard";
      set({ isLoading: false, error: message });
      throw new Error(message);
    }
  },

  clearError: () => set({ error: null }),
}));
