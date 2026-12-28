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

/** Weeks from the week of `from` to the week of `to`; 0 when it is the same one. */
export const weeksApart = (from: Date, to: Date): number => {
  const monday = (d: Date) => new Date(getWeekRange(d).startDate).getTime();
  return Math.round((monday(to) - monday(from)) / (7 * 24 * 60 * 60 * 1000));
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
