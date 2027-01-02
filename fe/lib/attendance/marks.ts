import type { AttendanceMark } from "@/lib/attendance/lesson-roster";

/** Nhãn trạng thái điểm danh khi chỉ xem. */
export const MARK_TAG: Record<
  AttendanceMark,
  { text: string; tone: "green" | "red" | "amber" | "violet" }
> = {
  present: { text: "Có mặt", tone: "green" },
  absent: { text: "Vắng", tone: "red" },
  late: { text: "Đi muộn", tone: "amber" },
  excused: { text: "Có phép", tone: "violet" },
};

/** Trạng thái tự chọn được. "Có phép" chỉ đến từ đơn xin nghỉ đã duyệt. */
export const MARK_CHOICES: {
  value: Exclude<AttendanceMark, "excused">;
  label: string;
  selected: string;
}[] = [
  { value: "present", label: "✓ Có mặt", selected: "bg-green-700 hover:bg-green-800" },
  { value: "absent", label: "✕ Vắng", selected: "bg-red-600 hover:bg-red-700" },
  { value: "late", label: "Đi muộn", selected: "bg-amber-700 hover:bg-amber-800" },
];

/** Mã lỗi của BE khi lưu điểm danh. */
export const ATTENDANCE_ERROR = {
  /** 409: giáo viên ghi ngoài giờ mở, kèm state, nextOpenAt, lockedAt. */
  closed: "ATTENDANCE_CLOSED",
  /** 400: admin đổi trạng thái đã có mà không ghi lý do. */
  reasonRequired: "ATTENDANCE_REASON_REQUIRED",
  /** 400: "Có phép" mà không có đơn đã duyệt. */
  excusedByLeaveOnly: "ATTENDANCE_EXCUSED_BY_LEAVE_ONLY",
};

export const errorCode = (error: unknown) =>
  (error as { response?: { data?: { code?: string } } } | undefined)?.response?.data?.code;
