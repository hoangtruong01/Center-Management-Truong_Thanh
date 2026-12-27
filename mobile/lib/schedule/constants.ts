/**
 * Constants and pure helpers of the schedule screen (app/(tabs)/schedule.tsx).
 * Moved out unchanged; kept outside app/ because every file there is a route.
 */

export const daysOfWeek = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
export const fullDaysOfWeek = [
  "Chủ nhật",
  "Thứ hai",
  "Thứ ba",
  "Thứ tư",
  "Thứ năm",
  "Thứ sáu",
  "Thứ bảy",
];

// Helper function to get week date range
export function getWeekRange(date: Date) {
  const dayOfWeek = date.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(date);
  monday.setDate(date.getDate() + diffToMonday);
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  return { startDate: monday.toISOString(), endDate: sunday.toISOString() };
}

// Status colors matching web
export const getStatusConfig = (status?: string) => {
  switch (status) {
    case "present":
      return {
        colors: ["#10B981", "#059669"],
        icon: "checkmark-circle",
        label: "Có mặt",
      };
    case "absent":
      return {
        colors: ["#EF4444", "#DC2626"],
        icon: "close-circle",
        label: "Vắng",
      };
    case "late":
      return { colors: ["#F59E0B", "#D97706"], icon: "time", label: "Đi trễ" };
    case "excused":
      return {
        colors: ["#8B5CF6", "#7C3AED"],
        icon: "document-text",
        label: "Có phép",
      };
    case "approved":
      return {
        colors: ["#10B981", "#059669"],
        icon: "checkmark-circle",
        label: "Đã xác nhận",
      };
    case "pending":
      return {
        colors: ["#F59E0B", "#D97706"],
        icon: "time",
        label: "Chờ duyệt",
      };
    case "cancelled":
      return {
        colors: ["#EF4444", "#DC2626"],
        icon: "close-circle",
        label: "Đã hủy",
      };
    default:
      return {
        colors: ["#3B82F6", "#2563EB"],
        icon: "calendar",
        label: "Sắp tới",
      };
  }
};

export interface TimetableItem {
  classId: string;
  className: string;
  subject: string;
  startTime: string;
  endTime: string;
  room?: string;
  teacherName?: string;
  branchName?: string;
  colorIndex?: number;
  // Irregular session fields
  sessionId?: string;
  sessionTitle?: string;
  sessionType?: string;
  isIrregular?: boolean;
  /** Lesson given in someone else's class ("Dạy thay"). */
  isSubstitute?: boolean;
  /** Session status from the server: "pending" (waiting for admin), "approved", "cancelled". */
  sessionStatus?: string;
  /** Fixed slot whose lesson was cancelled (shown "Nghỉ · <lý do>"). */
  isCancelledSlot?: boolean;
  cancelReason?: string;
  /** id of the cancelled session (admin "Khôi phục buổi"). */
  cancelledSessionId?: string;
}

// Class colors for admin view
export const CLASS_COLORS: [string, string][] = [
  ["#3B82F6", "#2563EB"],
  ["#10B981", "#059669"],
  ["#8B5CF6", "#7C3AED"],
  ["#F59E0B", "#D97706"],
  ["#EC4899", "#DB2777"],
  ["#14B8A6", "#0D9488"],
  ["#6366F1", "#4F46E5"],
  ["#F43F5E", "#E11D48"],
  ["#06B6D4", "#0891B2"],
  ["#84CC16", "#65A30D"],
];

// Time slots for admin timetable (7:00 - 21:00)
export const TIME_SLOTS = [
  "07:00",
  "08:00",
  "09:00",
  "10:00",
  "11:00",
  "12:00",
  "13:00",
  "14:00",
  "15:00",
  "16:00",
  "17:00",
  "18:00",
  "19:00",
  "20:00",
  "21:00",
];
