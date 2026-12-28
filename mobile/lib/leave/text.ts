import { dayText, formatDateVN, formatTimeVN } from "@/lib/format/date";
import { vnClock } from "@/lib/home/vn-clock";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import type { Tone } from "@/lib/theme/colors";
import type { LeaveLesson, LeaveReason, LeaveRequest, LeaveStatus } from "./api";

export const REASON_TEXT: Record<LeaveReason, string> = { sick: "Ốm", family: "Việc gia đình", other: "Khác" };

export const STATUS_PILL: Record<LeaveStatus, { label: string; tone: Tone }> = {
  pending: { label: "Chờ duyệt", tone: "amber" },
  approved: { label: "Đã duyệt", tone: "green" },
  rejected: { label: "Không duyệt", tone: "red" },
  cancelled: { label: "Đã huỷ", tone: "gray" },
};

const WEEKDAYS = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];

/** Day in Vietnam, YYYY-MM-DD. */
export const vnDay = (time: string | number | Date): string => localDateKey(vnClock(time));

/** "28/12" */
const shortDay = (time: string) => formatDateVN(time).slice(0, 5);

/** "Thứ hai 28/12, 18:00" */
export const lessonText = (startTime: string): string =>
  `${WEEKDAYS[vnClock(startTime).getDay()]} ${shortDay(startTime)}, ${formatTimeVN(startTime)}`;

/** "Thứ hai 28/12, 18:00"; "2 buổi: thứ hai 28/12, 18:00 và thứ năm 31/12, 18:00". */
export function lessonsText(lessons: { startTime: string }[]): string {
  const all = lessons.map((l) => lessonText(l.startTime));
  if (all.length < 2) return all[0] ?? "";
  const low = all.map((t) => t.charAt(0).toLowerCase() + t.slice(1));
  return `${all.length} buổi: ${low.slice(0, -1).join("; ")} và ${low[low.length - 1]}`;
}

/** One line in the admin's list: "Toán 9A, thứ hai 28/12. Ốm", "Toán 9A, 2 buổi từ 28/12. Ốm". */
export function shortText(r: Pick<LeaveRequest, "class" | "lessons" | "reason">): string {
  const [first] = r.lessons;
  const when = !first
    ? ""
    : r.lessons.length > 1
      ? `${r.lessons.length} buổi từ ${shortDay(first.startTime)}`
      : `${WEEKDAYS[vnClock(first.startTime).getDay()].toLowerCase()} ${shortDay(first.startTime)}`;
  return `${[r.class?.name, when].filter(Boolean).join(", ")}. ${REASON_TEXT[r.reason]}`;
}

/** "Phụ huynh gửi 20:15 hôm nay" */
export const sentText = (r: Pick<LeaveRequest, "createdAt">): string =>
  r.createdAt ? `Phụ huynh gửi ${dayText(r.createdAt)}` : "";

/** One line per class: "Toán 9A: 28/12, 31/12". */
export function linesByClass(lessons: Pick<LeaveLesson, "classId" | "className" | "startTime">[]): string[] {
  const byClass = new Map<string, { name: string; days: string[] }>();
  for (const l of lessons) {
    const row = byClass.get(l.classId) ?? { name: l.className, days: [] };
    row.days.push(shortDay(l.startTime));
    byClass.set(l.classId, row);
  }
  return [...byClass.values()].map(({ name, days }) => `${name}: ${days.join(", ")}`);
}

/** "Gửi lúc 20:15 ngày 27/12"; the answer replaces it once given. */
export function historyText(r: LeaveRequest): string {
  if (r.status === "approved" && r.reviewedAt) {
    return `${r.reviewedBy?.name ?? "Trung tâm"} duyệt ngày ${shortDay(r.reviewedAt)}`;
  }
  return r.createdAt ? `Gửi lúc ${formatTimeVN(r.createdAt)} ngày ${shortDay(r.createdAt)}` : "";
}

export const answerFrom = (r: LeaveRequest): string =>
  r.reviewedBy?.role === "teacher" ? "Giáo viên trả lời:" : "Trung tâm trả lời:";

const ATTENDED = new Set(["present", "absent", "late", "excused", "cancelled"]);

/** Badge of a timetable row with a request; null: keep the row's own one. */
export function lessonBadge(leave: LeaveLesson["leave"] | undefined, attendance?: string) {
  if (!leave || ATTENDED.has(attendance ?? "")) return null;
  if (leave.status === "pending") return { label: "Đã xin nghỉ, chờ duyệt", tone: "amber" as Tone, icon: "hourglass" as const };
  if (leave.status === "approved") return { label: "Có phép", tone: "violet" as Tone, icon: "document-text" as const };
  return null;
}
