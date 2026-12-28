import { create } from "zustand";
import api from "@/lib/api";
import { EMPTY_ATTENDANCE_STATS, normalizeAttendanceStats, type AttendanceStats } from "@/lib/attendance-rate";
import { logWarn } from "@/lib/log";

export interface Session {
  _id: string;
  id?: string;
  classId: string | { _id: string; name: string };
  startTime: string;
  endTime: string;
  /** regular = buổi thường, makeup = học bù, exam = kiểm tra. */
  type?: "regular" | "makeup" | "exam";
  title?: string;
  room?: string;
  topic?: string;
  teacherId?: string | { _id: string; name: string };
  /** Trạng thái buổi học ở BE: pending = GV tạo, chờ admin duyệt. */
  status: "pending" | "approved" | "cancelled";
  cancelReason?: string;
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
    subject?: string;
    description?: string;
    teacherName: string;
    schedule: Array<{
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      room?: string;
    }>;
    studentCount: number;
  }>;
  /** Mọi buổi đã duyệt hoặc đã huỷ (không gồm pending), dùng cho lịch tuần: buổi huỷ hiện "Nghỉ". */
  scheduleSessions: Session[];
  /** Không tải được lớp hoặc buổi học: lịch ở trên bị thiếu. */
  scheduleFailed: boolean;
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
      ] = await Promise.allSettled([
        api.get("/classes", { params: { studentId } }),
        // BE trả mọi buổi của các lớp HS đang học (404 nếu không có quyền); lọc ở dưới
        api.get("/sessions", { params: { studentId } }),
        api.get("/assessments", { params: { studentId, limit: 10 } }),
        api.get("/attendance/statistics", { params: { studentId } }),
      ]);

      // Process classes
      const classes =
        classesRes.status === "fulfilled"
          ? Array.isArray(classesRes.value.data)
            ? classesRes.value.data
            : classesRes.value.data.classes || []
          : [];

      if (sessionsRes.status === "rejected") {
        logWarn("Không tải được buổi học của học sinh:", sessionsRes.reason);
      }
      const sessionsRaw: Session[] =
        sessionsRes.status === "fulfilled"
          ? Array.isArray(sessionsRes.value.data)
            ? sessionsRes.value.data
            : sessionsRes.value.data.sessions || []
          : [];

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
        className: a.class?.name || "—",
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

      set({
        data: {
          classes: classes.map((c: any) => ({
            _id: c._id,
            name: c.name,
            subject: c.subject,
            description: c.description,
            teacherName: c.teacherId?.name || c.teacher?.name || "Chưa có GV",
            schedule: c.schedule || [],
            studentCount: c.studentIds?.length || 0,
            status: c.status || "active",
          })),
          // Buổi "pending" (GV tạo, chờ admin duyệt) chưa chắc diễn ra nên không hiện cho HS
          scheduleSessions: sessionsRaw.filter((s) => s.status !== "pending"),
          scheduleFailed: classesRes.status === "rejected" || sessionsRes.status === "rejected",
          recentGrades,
          attendanceStats,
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
