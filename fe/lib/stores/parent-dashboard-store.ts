import { create } from "zustand";
import api from "@/lib/api";
import { EMPTY_ATTENDANCE_STATS, normalizeAttendanceStats, type AttendanceStats } from "@/lib/attendance-rate";
import { logError, logWarn } from "@/lib/log";

export interface ChildInfo {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  studentCode?: string;
  dateOfBirth?: string;
  avatarUrl?: string;
  /** Con đã lưu trữ: PH vẫn xem được lịch sử. */
  archivedAt?: string;
}

export interface ChildClassInfo {
  _id: string;
  name: string;
  description?: string;
  subject?: string;
  teacherName: string;
  teacherId?: string;
  schedule: Array<{
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    room?: string;
  }>;
  studentCount: number;
}

export interface ChildSession {
  _id: string;
  classId: string;
  className: string;
  date: string;
  startTime: string;
  endTime: string;
  /** regular = buổi thường, makeup = học bù, exam = kiểm tra. */
  type?: "regular" | "makeup" | "exam";
  title?: string;
  room?: string;
  teacherId?: string | { _id: string; name: string };
  cancelReason?: string;
  topic?: string;
  /** Trạng thái buổi ở BE. Store đã bỏ buổi "pending" nên thực tế chỉ còn approved/cancelled. */
  status: "pending" | "approved" | "cancelled";
  attendanceStatus?: "present" | "absent" | "late" | "excused" | null;
}

export interface ChildGrade {
  _id: string;
  title: string;
  className: string;
  classId?: string | null;
  teacherName?: string | null;
  score: number | null;
  maxScore: number | null;
  percentage: number | null;
  assessedAt: string | null;
  weight?: number | null;
  type?: string | null;
  feedback?: string | null;
  dueDate?: string | null;
  submittedAt?: string | null;
}

export interface ParentDashboardData {
  /** Con đang xem. */
  child: ChildInfo | null;
  /** Mọi con đã liên kết (admin gán hoặc khớp email). */
  children: ChildInfo[];
  classes: ChildClassInfo[];
  /** Mọi buổi đã duyệt hoặc đã huỷ (không gồm pending) của các lớp con đang học. */
  scheduleSessions: ChildSession[];
  recentGrades: ChildGrade[];
  attendanceRecords: Array<{
    _id: string;
    status: "present" | "absent" | "late" | "excused";
    sessionId:
      | {
          _id: string;
          startTime: string;
          classId: { _id: string; name: string } | string;
        }
      | string;
    createdAt: string;
  }>;
  attendanceStats: AttendanceStats;
}

interface ParentDashboardState {
  data: ParentDashboardData | null;
  isLoading: boolean;
  error: string | null;
}

interface ParentDashboardActions {
  fetchDashboardData: (parentId: string) => Promise<void>;
  clearError: () => void;
}

export const useParentDashboardStore = create<
  ParentDashboardState & ParentDashboardActions
>((set) => ({
  data: null,
  isLoading: false,
  error: null,

  fetchDashboardData: async (parentId: string) => {
    set({ isLoading: true, error: null });

    try {
      let children: ChildInfo[];
      try {
        const res = await api.get<ChildInfo[]>(`/users/parent/${parentId}/children`);
        children = res.data;
      } catch (e) {
        logError("Không tải được danh sách con:", e);
        set({ data: null, isLoading: false, error: "Không tải được thông tin con. Vui lòng tải lại trang." });
        return;
      }

      // Chưa có ô chọn con: xem con đầu tiên còn học.
      const child = children.find((c) => !c.archivedAt) ?? children[0] ?? null;

      if (!child) {
        // No child found
        set({
          data: {
            child: null,
            children: [],
            classes: [],
            scheduleSessions: [],
            recentGrades: [],
            attendanceRecords: [],
            attendanceStats: EMPTY_ATTENDANCE_STATS,
          },
          isLoading: false,
        });
        return;
      }

      const childId = child._id;

      // Fetch data for the child (similar to student dashboard)
      const [
        classesRes,
        sessionsRes,
        assessmentsRes,
        attendanceRes,
      ] = await Promise.allSettled([
        api.get("/classes", { params: { studentId: childId } }),
        // BE trả mọi buổi của các lớp con đang học (404 nếu không phải con mình); lọc ở dưới
        api.get("/sessions", { params: { studentId: childId } }),
        api.get("/assessments", { params: { studentId: childId, limit: 10 } }),
        api.get("/attendance/statistics", { params: { studentId: childId } }),
      ]);

      // Process classes
      const classes =
        classesRes.status === "fulfilled"
          ? Array.isArray(classesRes.value.data)
            ? classesRes.value.data
            : classesRes.value.data.classes || []
          : [];

      // Process sessions with attendance.
      // Bỏ buổi "pending" (GV tạo, chờ admin duyệt): chưa chắc diễn ra.
      if (sessionsRes.status === "rejected") {
        logWarn("Không tải được buổi học của con:", sessionsRes.reason);
      }
      const sessionsRaw = (
        sessionsRes.status === "fulfilled"
          ? Array.isArray(sessionsRes.value.data)
            ? sessionsRes.value.data
            : sessionsRes.value.data.sessions || []
          : []
      ).filter((s: { status?: string }) => s.status !== "pending");

      // Fetch attendance records for the child
      let attendanceRecords: any[] = [];
      try {
        const attendanceRecordsRes = await api.get("/attendance", {
          params: { studentId: childId },
        });
        attendanceRecords = Array.isArray(attendanceRecordsRes.data)
          ? attendanceRecordsRes.data
          : attendanceRecordsRes.data.attendance || [];
      } catch (e) {
        logError("Error fetching attendance records:", e);
      }

      const scheduleSessions = sessionsRaw.map((s: any) => {
        // Try to find attendance by sessionId first
        let attendanceRecord = attendanceRecords.find(
          (r: any) => r.sessionId === s._id || r.sessionId?._id === s._id,
        );

        // If not found, try to find by date, chỉ trong cùng lớp (không lấy điểm danh lớp khác cùng ngày)
        if (!attendanceRecord) {
          const sessionDate = new Date(s.date || s.startTime);
          sessionDate.setHours(0, 0, 0, 0);
          const classId = s.classId?._id || s.classId;
          attendanceRecord = attendanceRecords.find((r: any) => {
            const session = r.sessionId;
            if (session?.startTime) {
              const attDate = new Date(session.startTime);
              attDate.setHours(0, 0, 0, 0);
              const attClassId = session.classId?._id || session.classId;
              return (
                attDate.getTime() === sessionDate.getTime() &&
                attClassId === classId
              );
            }
            return false;
          });
        }

        return {
          _id: s._id,
          classId: s.classId?._id || s.classId,
          className: s.class?.name || s.classId?.name || "Lớp học",
          date: s.date || s.startTime,
          startTime: s.startTime,
          endTime: s.endTime,
          type: s.type,
          title: s.title,
          room: s.room,
          teacherId: s.teacherId,
          cancelReason: s.cancelReason,
          topic: s.topic,
          status: s.status,
          attendanceStatus: attendanceRecord?.status || null,
        };
      });

      // Process assessments
      const assessmentsRaw =
        assessmentsRes.status === "fulfilled"
          ? Array.isArray(assessmentsRes.value.data)
            ? assessmentsRes.value.data
            : assessmentsRes.value.data.assessments || []
          : [];

      const recentGrades = assessmentsRaw
        .map((a: any) => {
          const score = typeof a.score === "number" ? a.score : null;
          const maxScore = typeof a.maxScore === "number" ? a.maxScore : null;
          const calculatedPercentage =
            score !== null && maxScore && maxScore > 0
              ? Math.round(((score / maxScore) * 100 + Number.EPSILON) * 10) /
                10
              : null;
          const payloadPercentage =
            typeof a.percentage === "number"
              ? a.percentage
              : typeof a.percentage === "string"
                ? Number(a.percentage)
                : null;
          const rawPercentage =
            typeof payloadPercentage === "number" &&
            !Number.isNaN(payloadPercentage)
              ? Math.round((payloadPercentage + Number.EPSILON) * 10) / 10
              : null;
          const percentage = calculatedPercentage ?? rawPercentage;
          const assessedAt =
            a.assessedAt ||
            a.submittedAt ||
            a.dueDate ||
            a.updatedAt ||
            a.createdAt ||
            null;
          const rawClassName =
            a.class?.name ||
            a.className ||
            a.class?.className ||
            a.subject ||
            null;
          const className =
            rawClassName && rawClassName !== "N/A" ? rawClassName : "Lớp học";
          const maybeClassId =
            typeof a.classId !== "undefined" && a.classId !== null
              ? a.classId
              : a.class?._id;
          const classId =
            typeof maybeClassId === "string"
              ? maybeClassId
              : typeof maybeClassId?.toString === "function"
                ? maybeClassId.toString()
                : null;
          const teacherName =
            a.class?.teacher?.name ||
            a.class?.teacherId?.name ||
            a.teacher?.name ||
            a.teacherId?.name ||
            a.teacherName ||
            null;

          return {
            _id: a._id,
            title: a.title,
            className,
            classId,
            teacherName,
            score,
            maxScore,
            percentage,
            assessedAt,
            weight: typeof a.weight === "number" ? a.weight : null,
            type: a.type || null,
            feedback: a.feedback || null,
            dueDate: a.dueDate || null,
            submittedAt: a.submittedAt || null,
          };
        })
        .sort((a: any, b: any) => {
          const aTime = a.assessedAt ? new Date(a.assessedAt).getTime() : 0;
          const bTime = b.assessedAt ? new Date(b.assessedAt).getTime() : 0;
          return bTime - aTime;
        });

      // Process attendance stats: lỗi tải hoặc chưa có buổi => rate null (UI hiện "—", không hiện 0%)
      const attendanceStats =
        attendanceRes.status === "fulfilled"
          ? normalizeAttendanceStats(attendanceRes.value.data)
          : EMPTY_ATTENDANCE_STATS;

      set({
        data: {
          child,
          children,
          classes: classes.map((c: any) => ({
            _id: c._id,
            name: c.name,
            description: c.description,
            subject: c.subject,
            teacherName: c.teacherId?.name || c.teacher?.name || "—",
            teacherId: c.teacherId?._id || c.teacher?._id || c.teacherId,
            schedule: c.schedule || [],
            studentCount: c.studentIds?.length || 0,
            status: c.status || "active",
          })),
          scheduleSessions,
          recentGrades,
          attendanceRecords,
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
