import type { LeaveLesson, LeaveReason, LeaveRequest, LeaveStatus } from "@/lib/leave/api";
import type { TagTone } from "@/lib/overview/lessons";
import { vnClock } from "@/lib/overview/vn-clock";
import { toHHMM } from "@/lib/schedule/match-slots";
import { formatDayMonth } from "@/lib/schedule/week";

export const REASON_TEXT: Record<LeaveReason, string> = {
  sick: "Ốm",
  family: "Việc gia đình",
  other: "Khác",
};

export const STATUS_TAG: Record<LeaveStatus, { label: string; tone: TagTone }> = {
  pending: { label: "Chờ duyệt", tone: "amber" },
  approved: { label: "Đã duyệt", tone: "green" },
  rejected: { label: "Không duyệt", tone: "red" },
  cancelled: { label: "Đã hủy", tone: "gray" },
};

const WEEKDAYS = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];

const dayMonth = (time: string) => formatDayMonth(vnClock(time));
const clock = (time: string) => toHHMM(vnClock(time));

/** "Thứ hai 28/12, 18:00", có `endTime` thì thêm "- 19:30". */
export const lessonText = (startTime: string, endTime?: string) =>
  `${WEEKDAYS[vnClock(startTime).getDay()]} ${dayMonth(startTime)}, ${clock(startTime)}` +
  (endTime ? ` - ${clock(endTime)}` : "");

/** Mỗi lớp một dòng: "Toán 9A: 28/12, 31/12". */
export function linesByClass(lessons: LeaveLesson[]): string[] {
  const byClass = new Map<string, { name: string; days: string[] }>();
  for (const { classId, className, startTime } of lessons) {
    const line = byClass.get(classId) ?? { name: className, days: [] };
    line.days.push(dayMonth(startTime));
    byClass.set(classId, line);
  }
  return [...byClass.values()].map(({ name, days }) => `${name}: ${days.join(", ")}`);
}

/** "Gửi lúc 20:15 ngày 27/12"; duyệt rồi thì là ai duyệt, ngày nào. */
export function historyText({ status, createdAt, reviewedAt, reviewedBy }: LeaveRequest): string {
  return status === "approved" && reviewedAt
    ? `${reviewedBy?.name ?? "Trung tâm"} duyệt ngày ${dayMonth(reviewedAt)}`
    : `Gửi lúc ${clock(createdAt)} ngày ${dayMonth(createdAt)}`;
}

export const answerFrom = ({ reviewedBy }: LeaveRequest) =>
  reviewedBy?.role === "teacher" ? "Giáo viên trả lời:" : "Trung tâm trả lời:";

/** Nhãn trên buổi có đơn; undefined thì buổi giữ nhãn vốn có. */
export const lessonBadge = (status: LeaveStatus | undefined): { label: string; tone: TagTone } | undefined =>
  status === "pending"
    ? { label: "Đã xin nghỉ, chờ duyệt", tone: "amber" }
    : status === "approved"
      ? { label: "Có phép", tone: "violet" }
      : undefined;
