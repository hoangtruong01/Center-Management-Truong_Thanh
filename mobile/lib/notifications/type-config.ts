import type { Tone } from "@/lib/theme/colors";

/**
 * Look of a notification by its `type`. BE types seen: info, warning, success,
 * error, assignment, grade, urgent (chronic-absence alert to admins,
 * attendance.service.ts) and class_transfer (approvals.service.ts).
 * Unknown types fall back to "Thông tin".
 */
export const ANNOUNCEMENT = "announcement";

export interface NotificationTypeConfig {
  icon:
    | "checkmark-circle"
    | "warning"
    | "close-circle"
    | "document-text"
    | "ribbon"
    | "alert-circle"
    | "swap-horizontal"
    | "alarm"
    | "megaphone"
    | "information-circle";
  tone: Tone;
  label: string;
}

/** `link`: a warning about a fee is an overdue one, red like its "Quá hạn" label. */
export function notificationTypeConfig(type: string | undefined | null, link?: string | null): NotificationTypeConfig {
  switch (type) {
    case "success":
      return { icon: "checkmark-circle", tone: "green", label: "Thành công" };
    case "warning":
      return { icon: "warning", tone: link?.startsWith("/(tabs)/payments") ? "red" : "amber", label: "Cảnh báo" };
    case "reminder":
      return { icon: "alarm", tone: "violet", label: "Nhắc nhở" };
    case "error":
      return { icon: "close-circle", tone: "red", label: "Lỗi" };
    case "urgent":
      return { icon: "alert-circle", tone: "red", label: "Khẩn cấp" };
    case "assignment":
      return { icon: "document-text", tone: "violet", label: "Bài tập mới" };
    case "grade":
      return { icon: "ribbon", tone: "green", label: "Đã chấm điểm" };
    case "incident":
      return { icon: "alert-circle", tone: "amber", label: "Sự cố" };
    case "class_transfer":
      return { icon: "swap-horizontal", tone: "brand", label: "Chuyển lớp" };
    case ANNOUNCEMENT:
      return { icon: "megaphone", tone: "brand", label: "Thông báo từ trung tâm" };
    default:
      return { icon: "information-circle", tone: "brand", label: "Thông tin" };
  }
}
