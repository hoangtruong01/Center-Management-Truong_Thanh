import api from "@/lib/api";
import { EMPTY_ATTENDANCE_STATS, normalizeAttendanceStats } from "@/lib/attendance-rate";
import { logError, logWarn } from "@/lib/log";
import type { ChildData } from "@/lib/stores/parent-dashboard-store";

export const EMPTY_CHILD_DATA: ChildData = {
  classes: [],
  scheduleSessions: [],
  recentGrades: [],
  attendanceRecords: [],
  attendanceStats: EMPTY_ATTENDANCE_STATS,
};

interface LoadedChild {
  data: ChildData;
  /** BE không cho xem con này nữa (vd. trung tâm vừa bỏ liên kết). */
  denied: boolean;
  /** Không tải được lớp hoặc lịch: đừng hiện như thể con chưa có lớp. */
  failed: boolean;
}

const isDenied = (reason: unknown) =>
  [403, 404].includes((reason as { response?: { status?: number } })?.response?.status ?? 0);

/** Lớp, buổi học, điểm và chuyên cần của một con. */
export async function loadChildData(childId: string): Promise<LoadedChild> {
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

  return {
    data: {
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
    denied: [classesRes, sessionsRes].some((r) => r.status === "rejected" && isDenied(r.reason)),
    failed: classesRes.status === "rejected" || sessionsRes.status === "rejected",
  };
}
