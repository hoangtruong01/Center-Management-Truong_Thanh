import type { Class } from "@/lib/stores";

/** Short names of the days, Sunday first as in `dayOfWeek` */
export const DAYS_OF_WEEK = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
export const DAYS_OF_WEEK_FULL = [
  "Chủ nhật",
  "Thứ 2",
  "Thứ 3",
  "Thứ 4",
  "Thứ 5",
  "Thứ 6",
  "Thứ 7",
];

export const GRADE_LEVELS = ["10", "11", "12", "9", "8", "7", "6"];

export const scheduleText = (schedule: Class["schedule"]) =>
  schedule.map((s) => `${DAYS_OF_WEEK[s.dayOfWeek]} ${s.startTime}-${s.endTime}`).join(", ");

export const teacherName = (c: Class) => c.teacher?.fullName || c.teacher?.name || "Chưa phân công";

export const branchName = (c: Class) => (c.branch ? c.branch.name : "Chưa xác định");
