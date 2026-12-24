/**
 * Look of a notification by its `type`. BE types seen: info, warning, success,
 * error, assignment, grade, urgent (chronic-absence alert to admins,
 * attendance.service.ts) and class_transfer (approvals.service.ts).
 * Unknown types fall back to "Thông tin".
 */
export interface NotificationTypeConfig {
  icon:
    | "checkmark-circle"
    | "warning"
    | "close-circle"
    | "document-text"
    | "ribbon"
    | "alert-circle"
    | "swap-horizontal"
    | "information-circle";
  colors: [string, string];
  bgColor: string;
  label: string;
}

export function notificationTypeConfig(type: string | undefined | null): NotificationTypeConfig {
  switch (type) {
    case "success":
      return { icon: "checkmark-circle", colors: ["#10B981", "#059669"], bgColor: "#D1FAE5", label: "Thành công" };
    case "warning":
      return { icon: "warning", colors: ["#F59E0B", "#D97706"], bgColor: "#FEF3C7", label: "Cảnh báo" };
    case "error":
      return { icon: "close-circle", colors: ["#EF4444", "#DC2626"], bgColor: "#FEE2E2", label: "Lỗi" };
    case "urgent":
      return { icon: "alert-circle", colors: ["#DC2626", "#B91C1C"], bgColor: "#FEE2E2", label: "Khẩn cấp" };
    case "assignment":
      return { icon: "document-text", colors: ["#8B5CF6", "#7C3AED"], bgColor: "#EDE9FE", label: "Bài tập mới" };
    case "grade":
      return { icon: "ribbon", colors: ["#0EA5E9", "#0284C7"], bgColor: "#E0F2FE", label: "Đã chấm điểm" };
    case "incident":
      return { icon: "alert-circle", colors: ["#F59E0B", "#D97706"], bgColor: "#FEF3C7", label: "Sự cố" };
    case "class_transfer":
      return { icon: "swap-horizontal", colors: ["#14B8A6", "#0D9488"], bgColor: "#CCFBF1", label: "Chuyển lớp" };
    default:
      return { icon: "information-circle", colors: ["#3B82F6", "#2563EB"], bgColor: "#DBEAFE", label: "Thông tin" };
  }
}
