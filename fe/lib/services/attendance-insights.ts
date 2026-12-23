import api from "@/lib/api";

/**
 * GET /attendance/alerts: HS vắng kéo dài (>= 3 buổi liên tiếp, bỏ qua buổi có phép;
 * hoặc vắng >= 20%, ít nhất 2 buổi, trong 30 ngày), theo từng lớp.
 * GET /attendance/class-summary: tỉ lệ chuyên cần theo lớp, mặc định 30 ngày.
 * Buổi chưa điểm danh được BE tính là vắng (chỉ từ ngày HS vào lớp).
 */

export type AlertReason = "consecutive" | "rate";

export interface AttendanceAlert {
  studentId: string;
  studentName: string;
  studentCode: string | null;
  /** Chỉ admin nhận trường này. */
  parentPhone?: string | null;
  classId: string;
  className: string;
  branchId: string | null;
  reasons: AlertReason[];
  consecutiveAbsences: number;
  lastAbsentAt: string | null;
  absent: number;
  total: number;
  absentRate: number;
  attendanceRate: number;
}

export interface AttendanceAlertsResponse {
  windowDays: number;
  from: string;
  to: string;
  thresholds: {
    consecutiveAbsences: number;
    absentRatePercent: number;
    minAbsences: number;
  };
  /** Tổng số cảnh báo (trước khi cắt theo limit). */
  total: number;
  byClass: Array<{ classId: string; className: string; count: number }>;
  items: AttendanceAlert[];
}

export interface ClassAttendanceSummary {
  classId: string;
  className: string;
  branchId: string | null;
  sessions: number;
  students: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  total: number;
  /** null: chưa có buổi nào trong khoảng. */
  rate: number | null;
}

export interface ClassSummaryResponse {
  from: string;
  to: string;
  items: ClassAttendanceSummary[];
}

/** branchId rỗng = mọi cơ sở. */
const branchParam = (branchId?: string) =>
  branchId ? { branchId } : {};

export async function fetchAttendanceAlerts(params: {
  branchId?: string;
  classId?: string;
  limit?: number;
} = {}): Promise<AttendanceAlertsResponse> {
  const { data } = await api.get<AttendanceAlertsResponse>(
    "/attendance/alerts",
    {
      params: {
        ...branchParam(params.branchId),
        ...(params.classId ? { classId: params.classId } : {}),
        ...(params.limit ? { limit: params.limit } : {}),
      },
    },
  );
  return data;
}

export async function fetchClassAttendanceSummary(params: {
  branchId?: string;
  classId?: string;
  from?: string;
  to?: string;
} = {}): Promise<ClassSummaryResponse> {
  const { data } = await api.get<ClassSummaryResponse>(
    "/attendance/class-summary",
    {
      params: {
        ...branchParam(params.branchId),
        ...(params.classId ? { classId: params.classId } : {}),
        ...(params.from ? { from: params.from } : {}),
        ...(params.to ? { to: params.to } : {}),
      },
    },
  );
  return data;
}

/** Câu mô tả lý do cảnh báo, vd "Vắng 3 buổi liên tiếp · nghỉ 3/5 buổi (60%)". */
export function describeAlert(alert: AttendanceAlert): string {
  const parts: string[] = [];
  if (alert.reasons.includes("consecutive")) {
    parts.push(`Vắng ${alert.consecutiveAbsences} buổi liên tiếp`);
  }
  parts.push(
    `nghỉ ${alert.absent}/${alert.total} buổi (${alert.absentRate.toLocaleString("vi-VN")}%)`,
  );
  const text = parts.join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
