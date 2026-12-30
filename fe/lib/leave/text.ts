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

export const LESSON_NOTE = {
  active: "",
  cancelled: " (lớp nghỉ buổi này)",
  moved: " (đã dời sang ngày khác)",
};

const WEEKDAYS = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];

const dayMonth = (time: string) => formatDayMonth(vnClock(time));
const clock = (time: string) => toHHMM(vnClock(time));

/** "Thứ hai 28/12, 18:00", có `endTime` thì thêm "- 19:30". */
export const lessonText = (startTime: string, endTime?: string) =>
  `${WEEKDAYS[vnClock(startTime).getDay()]} ${dayMonth(startTime)}, ${clock(startTime)}` +
  (endTime ? ` - ${clock(endTime)}` : "");

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** "Thứ hai 28/12, 18:00"; "2 buổi: thứ hai 28/12, 18:00 và thứ năm 31/12, 18:00". */
export function lessonsText(lessons: { startTime: string }[]): string {
  const all = lessons.map((l) => lessonText(l.startTime));
  if (all.length < 2) return all[0] ?? "";
  const low = all.map(lower);
  return `${all.length} buổi: ${low.slice(0, -1).join("; ")} và ${low[low.length - 1]}`;
}

/** Một dòng trong hàng chờ của quản trị: "Toán 9A, thứ hai 28/12. Ốm", "Toán 9A, 2 buổi từ 28/12. Ốm". */
export function shortText(leave: LeaveRequest): string {
  const { lessons, reason } = leave;
  const day = dayMonth(lessons[0].startTime);
  const when =
    lessons.length > 1
      ? `${lessons.length} buổi từ ${day}`
      : lower(lessonText(lessons[0].startTime)).replace(/,.*/, "");
  return `${[leave.class?.name, when].filter(Boolean).join(", ")}. ${REASON_TEXT[reason]}`;
}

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

/** "Lê Thu trả lời ngày 28/12" */
export const reviewedText = ({ reviewedAt, reviewedBy }: LeaveRequest) =>
  reviewedAt ? `${reviewedBy?.name ?? "Trung tâm"} trả lời ngày ${dayMonth(reviewedAt)}` : "";

export const answerFrom = ({ reviewedBy }: LeaveRequest) =>
  reviewedBy?.role === "teacher" ? "Giáo viên trả lời:" : "Trung tâm trả lời:";

/** Nhãn trên buổi có đơn; undefined thì buổi giữ nhãn vốn có. */
export const lessonBadge = (status: LeaveStatus | undefined): { label: string; tone: TagTone } | undefined =>
  status === "pending"
    ? { label: "Đã xin nghỉ, chờ duyệt", tone: "amber" }
    : status === "approved"
      ? { label: "Có phép", tone: "violet" }
      : undefined;
