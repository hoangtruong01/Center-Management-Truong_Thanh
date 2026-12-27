import { errorCode, firstServerText, friendlyError } from "@/lib/errors";

/**
 * Errors of POST /sessions, /sessions/bulk and PATCH /sessions/:id
 * ({ statusCode, code, message }). The message shown is chosen from the code,
 * so it stays right even if the server wording changes.
 */
const SESSION_MESSAGES: Record<string, string> = {
  SESSION_CLASS_REQUIRED: "Hãy chọn lớp bạn dạy cho buổi học này.",
  SESSION_IN_PAST: "Không tạo hoặc dời buổi học vào thời điểm đã qua.",
  SESSION_INVALID_RANGE: "Giờ kết thúc phải sau giờ bắt đầu.",
  SESSION_FIELD_ADMIN_ONLY:
    "Chỉ quản trị viên được đổi trạng thái, lớp hoặc giáo viên của buổi học.",
};

export function sessionErrorMessage(error: any, fallback: string): string {
  const code = errorCode(error);
  if (code === "TEACHER_CONFLICT") {
    const other = error?.response?.data?.conflicts?.[0]?.className;
    return other
      ? `Giáo viên đã có buổi của lớp ${other} vào giờ này.`
      : // The server hides the other class from a teacher who may not see it.
        (firstServerText(error) ?? "Giáo viên đã có buổi khác vào giờ này.");
  }
  if (code && SESSION_MESSAGES[code]) return SESSION_MESSAGES[code];
  if (error?.response?.status === 404) {
    return "Không tìm thấy lớp hoặc buổi học, hoặc bạn không có quyền với lớp này.";
  }
  return friendlyError(error, fallback);
}

/** Status of a session as shown on the schedule ("Chờ duyệt", "Đã hủy"). */
export const sessionStatusBadge = (status?: string) => {
  switch ((status || "").toLowerCase()) {
    case "pending":
      return { label: "Chờ duyệt", color: "#B45309", background: "#FEF3C7" };
    case "cancelled":
      return { label: "Đã hủy", color: "#B91C1C", background: "#FEE2E2" };
    default:
      return null;
  }
};
